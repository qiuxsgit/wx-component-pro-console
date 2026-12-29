// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { WorkspaceApplication } from '../../workspace'
import { api } from '../../lib/api'
import { Analytics } from './Analytics'

const mp = 'mp.analytics.view', ads = 'mp.ad_revenue.view', oa = 'oa.analytics.view'
const accounts = ['wx1', 'wx2', 'oa'].map(appid => ({ appid, account_type: appid === 'oa' ? 1 : 2, nick_name: appid, head_img: '', auth_status: 1 }))
const reply = (data: object = {}) => Response.json({ code: 200, data: { state: 'ok', ...data } })
let root: ReturnType<typeof createRoot>
const send = vi.fn<(url: string, options: RequestInit) => Promise<Response>>()

beforeEach(() => {
  const computed = window.getComputedStyle
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('getComputedStyle', (element: Element) => computed(element))
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
  send.mockReset().mockImplementation(async () => reply())
  vi.stubGlobal('fetch', send)
  root = createRoot(document.body.appendChild(document.createElement('div')))
})
afterEach(async () => {
  await act(async () => root.unmount())
  vi.unstubAllGlobals()
})

const mount = (permissions: string[], owner = false) => act(async () => {
  root.render(<Analytics workspace={{ tenant_id: '10', role: owner ? 'owner' : 'user', permissions, name: '空间', status: 1 }}
    accounts={accounts} projects={[]} />)
})
const urls = () => send.mock.calls.map(([url]) => new URL(url, 'http://localhost'))
const paths = () => urls().map(url => url.pathname.replace('/api/v1/tenants/10/analytics/', ''))
const click = (label: string) => act(async () => {
  Array.from(document.querySelectorAll('button')).find(b => b.textContent.replace(/\s/g, '') === label || b.getAttribute('aria-label') === label)!.click()
})

it('总览发九个独立请求，趋势延迟不阻塞其他结果，失败单块可重试', async () => {
  send.mockImplementation(async url => {
    if (url.includes('/trend?')) return new Promise(() => {})
    if (url.includes('/metrics/mp_visit_pv?')) return Response.json({ code: 500, message: '访问统计失败' })
    return reply({ value: 1024, total: 3 })
  })
  await mount([mp, ads, oa])
  expect(paths().sort()).toEqual(['metrics/mp_visit_uv_daily_avg','metrics/mp_visit_pv','metrics/oa_read_daily_avg',
    'metrics/oa_new_user','insights','trend','accounts','sources/distribution','sync/status'].sort())
  expect(new Set(urls().map(u => u.searchParams.get('end'))).size).toBe(1)
  expect(urls().every(u => u.searchParams.get('days') === '14')).toBe(true)
  expect(document.body.textContent).toContain('1,024')
  expect(document.body.textContent).toContain('访问统计失败')
  send.mockClear()
  await click('重试')
  expect(paths()).toEqual(['metrics/mp_visit_pv'])
})

it.each([
  [[], false, false], [[mp], true, false], [[ads], false, true], [[mp, ads], true, true],
] as const)('权限独立控制页签和请求 %j', async (permissions, access, revenue) => {
  await mount([...permissions])
  expect(document.body.textContent?.includes('工作空间总览')).toBe(access)
  expect(document.body.textContent?.includes('自营广告收益')).toBe(revenue)
  expect(paths().some(p => p.startsWith('metrics/mp'))).toBe(access)
  if (!access && revenue) {
    expect(paths().every(p => p.startsWith('publisher/') || p === 'sync/status')).toBe(true)
    expect(urls().find(u => u.pathname.endsWith('/sync/status'))?.searchParams.get('scope')).toBe('publisher')
    await click('查看全部')
    expect(paths()).toContain('publisher/insights')
    expect(paths()).not.toContain('insights')
  } else expect(paths().some(p => p.startsWith('publisher/'))).toBe(false)
})

it('切换指标仅刷新趋势，进入单账号取消旧请求，忽略迟到结果', async () => {
  let finish!: (response: Response) => void
  send.mockImplementation(async url => {
    if (url.includes('/accounts?')) return reply({ items: [{ appid:'wx2', name: '第二个账号' }] })
    if (url.includes('/metrics/mp_visit_pv?') && !url.includes('appid=')) return new Promise(resolve => { finish = resolve })
    return reply({ value: 111 })
  })
  await mount([mp])
  const signal = send.mock.calls.find(([url]) => url.includes('/metrics/mp_visit_pv?'))![1].signal
  send.mockClear()
  await click('新增用户')
  expect(paths()).toEqual(['trend'])
  send.mockClear()
  await click('第二个账号')
  expect(signal?.aborted).toBe(true)
  expect(urls().every(u => u.searchParams.get('appid') === 'wx2')).toBe(true)
  await act(async () => finish(reply({ value: 999 })))
  expect(document.body.textContent).not.toContain('999')
})

it('访问权限撤销后收益明细关闭，重新读取纯收益结果', async () => {
  send.mockImplementation(async () => reply({ items: [{ appid:'wx1', name:'收益账号' }] }))
  await mount([mp, ads])
  await click('自营广告收益')
  await click('收益账号')
  expect(paths()).toContain('publisher/efficiency')
  send.mockClear()
  await mount([ads])
  expect(document.querySelector('[role=dialog]')).toBeNull()
  expect(paths()).toContain('publisher/insights')
  await click('收益账号')
  expect(paths()).toContain('publisher/accounts/wx1')
  expect(paths()).not.toContain('publisher/efficiency')
  expect(document.body.textContent).not.toContain('人均收入')
})

it('结算累计卡不传日期，金额区分零和缺失，按账号和单号读取明细', async () => {
  send.mockImplementation(async url => {
    if (url.includes('settlement-totals/settled')) return reply({ state: 'empty', value: null })
    if (url.includes('settlement-totals')) return reply({ value: url.includes('penalty') ? 0 : 12.34 })
    if (url.includes('settlements?')) return reply({ items: [{ id: '0909', appid: 'wx1', name: '小程序甲', values: { amount: 6.78 }, labels: { status: '已结算' } }] })
    if (url.includes('settlements/0909')) return reply({ items: [{ name: '横幅广告', values: { amount: 3.21 } }] })
    return reply()
  })
  await mount([ads])
  expect(paths().some(p => p.includes('settlement'))).toBe(false)
  await act(async () => Array.from(document.querySelectorAll('label')).find(n => n.textContent === '结算记录')!.click())
  const totals = urls().filter(u => u.pathname.includes('settlement-totals'))
  expect(totals).toHaveLength(3)
  expect(totals.every(u => !u.searchParams.has('days') && !u.searchParams.has('end'))).toBe(true)
  expect(document.body.textContent).not.toMatch(/待核实|待核对/)
  expect(Array.from(document.querySelectorAll('.an-card strong, .an-card .an-state'), node => node.textContent)).toEqual(['¥12.34','¥0.00','—'])
  expect(document.body.textContent).toContain('¥6.78')
  await click('查看明细')
  expect(paths().at(-1)).toBe('publisher/settlements/0909')
  expect(document.querySelector('[role=dialog]')?.textContent).toContain('¥3.21')
  expect(urls().at(-1)?.searchParams.get('appid')).toBe('wx1')
})

it('授权与签约限制只在对应账号行显示，不将同一条原因重复作整页错误', async () => {
  const reason = '未完成服务商代运营签约（微信 1735）'
  send.mockImplementation(async url => url.includes('/sync/') ? reply({ state: 'partial', covered: 0, total: 2, blocked: 2,
    message: '2 个账号暂不可用', items: [{ name: '示例甲', kind: 'mp', state: 'blocked', message: reason },
      { name: '示例乙', kind: 'mp', state: 'blocked', message: '未授权流量主代运营（权限集 135）' }] }) : reply())
  await mount([ads])
  await click('同步状态')
  const dialog = document.querySelector('.ant-modal')!
  expect(dialog.textContent).toContain('示例甲')
  expect(dialog.textContent).toContain('示例乙')
  expect(dialog.textContent?.split(reason)).toHaveLength(2)
  expect(dialog.textContent?.split('2 个账号暂不可用')).toHaveLength(2)
  expect(dialog.textContent).not.toContain('失败')
  expect(dialog.textContent).not.toContain('0/2')
})

function syncEvents() {
  const encoder = new TextEncoder()
  let channel!: ReadableStreamDefaultController<Uint8Array>
  const stream = new ReadableStream<Uint8Array>({ start(c) { channel = c } })
  return {
    response: () => new Response(stream, { headers: { 'Content-Type': 'text/event-stream' } }),
    send: (event: object) => act(async () => channel.enqueue(encoder.encode('data: ' + JSON.stringify(event) + '\n\n'))),
    end: () => act(async () => channel.close()),
  }
}

it('仅所有者可提交，SSE 更新当前账号和日期，期间不轮询、不重载，完成后刷新一次', async () => {
  const feed = syncEvents()
  let done = false
  send.mockImplementation(async (url, options) => {
    if (options.method === 'POST') return feed.response()
    if (done && url.includes('/metrics/')) return new Promise(() => {})
    return reply({value: 123})
  })
  await mount([mp])
  await click('同步状态')
  expect(document.body.textContent).not.toContain('重新同步')
  await mount([], true)
  await click('同步状态')
  send.mockClear()
  await click('重新同步')
  const writes = send.mock.calls.filter(([, options]) => options.method === 'POST')
  expect(writes).toHaveLength(1)
  expect(writes[0][0]).toContain('/analytics/sync?')
  const headers = new Headers(writes[0][1].headers)
  expect(headers.get('X-Workspace-Request')).toBe('1')
  expect(headers.get('Accept')).toBe('text/event-stream')
  await feed.send({type:'started', completed:0,total:2})
  await feed.send({type:'progress',completed:0,total:2,appid:'wx1',name:'甲账号',kind:'sources',begin:'2026-12-21',end:'2026-12-21',step:2,steps:5})
  const modal = document.querySelector('[role=dialog]')!
  expect(modal.textContent).toContain('甲账号')
  expect(modal.textContent).toContain('访问来源')
  expect(modal.textContent).toContain('2026-12-21')
  await feed.send({type:'account_done',completed:1,total:2,appid:'wx1',state:'partial',message:'部分统计待补齐'})
  await feed.send({type:'account',completed:1,total:2,appid:'wx2',name:'乙账号'})
  expect(modal.textContent).toContain('乙账号')
  expect(document.querySelector('[role=dialog]')).toBe(modal)
  expect(paths()).toEqual(['sync'])
  done = true
  await feed.send({type:'done',completed:2,total:2,state:'partial'})
  await feed.end()
  expect(paths().filter(p => p === 'sync/status')).toHaveLength(1)
  expect(paths().filter(p => p.startsWith('metrics/'))).toHaveLength(4)
  expect(document.querySelector('.an-card strong')?.textContent).toContain('123')
  expect(document.querySelector('.an-card .an-loading')).toBeNull()
})

it('进度中断不会自动重发写请求或把未完成任务报为成功', async () => {
  const feed = syncEvents()
  send.mockImplementation(async (_, options) => options.method === 'POST' ? feed.response() : reply())
  await mount([],true)
  await click('同步状态')
  await click('重新同步')
  await feed.send({type:'started',completed:0,total:3})
  await feed.end()
  expect(document.querySelector('[role=alert]')?.textContent).toContain('中断')
  expect(send.mock.calls.filter(([,init])=>init.method==='POST')).toHaveLength(1)
})

it('按原范围读取渠道证据，点关闭后回到触发按钮', async () => {
  send.mockImplementation(async url => {
    if (url.includes('insights?')) return reply({ items: [{ kind: 'mp', appid: 'wx2', rule: 'source', title: '渠道上升', labels: { source: 's9' } }] })
    return reply()
  })
  await mount([mp])
  const note = document.querySelector<HTMLButtonElement>('.an-note')!
  note.focus()
  await click('渠道上升')
  expect(paths().at(-1)).toBe('insights/source/evidence')
  const query = urls().at(-1)!.searchParams
  expect(query.get('source')).toBe('s9')
  expect(query.get('appid')).toBe('wx2')
  await click('关闭')
  expect(document.activeElement).toBe(note)
})

it('逐日趋势保留缺日，键盘从首日移动，零值和缺失分开显示', async () => {
  send.mockImplementation(async () => reply({ points: [0, null, 20].map((value, i) => ({ date:'2026-12-0' + (i+1), value })) }))
  await mount([oa])
  const plot = document.querySelector<HTMLElement>('.an-plot')!
  expect(plot.querySelector('.an-current')!.getAttribute('d')?.match(/M/g)).toHaveLength(2)
  await act(async () => plot.focus())
  expect(plot.querySelector('b')!.textContent).toBe('0')
  await act(async () => { plot.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'ArrowRight' })) })
  expect(plot.querySelector('b')!.textContent).toBe('—')
})

async function select(index: number, label: string) {
  await act(async () => {
    document.querySelectorAll('.ant-select input')[index].dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
  })
  const options = document.querySelectorAll<HTMLElement>('.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option')
  await act(async () => Array.from(options).find(option => option.textContent.includes(label))!.click())
}

it('切换项目和账号中止未完成的请求，不能扩大到没有授权的类型', async () => {
  const project = { id: '999999999999999999', name: '仅小程序', appids: ['wx1', 'wx2'], version: 1, icon: '', description: '', creator_id: '1', created_at: '', updated_at: '' }
  send.mockImplementation(() => new Promise(() => {}))
  await act(async () => root.render(<Analytics workspace={{ tenant_id: '10', role: 'owner', permissions: [], name: '空间', status: 1 }}
    accounts={accounts} projects={[project]} />))
  const first = send.mock.calls.map(([, init]) => init.signal)
  send.mockClear()
  await select(0, project.name)
  expect(first.every(signal => signal?.aborted)).toBe(true)
  expect(urls().every(u => u.searchParams.get('project_id') === project.id && u.searchParams.get('kind') === 'mp')).toBe(true)
  expect([...document.querySelectorAll('button')].find(b => b.textContent === '公众号')?.disabled).toBe(true)
  const pending = send.mock.calls.map(([, init]) => init.signal)
  send.mockClear()
  await select(1, 'wx1')
  expect(pending.every(signal => signal?.aborted)).toBe(true)
  expect(urls()).toHaveLength(9)
  expect(urls().every(u => u.searchParams.get('project_id') === project.id && u.searchParams.get('appid') === 'wx1')).toBe(true)
})

it('在结算页调整天数只刷新账期和同步概况', async () => {
  await mount([ads])
  await act(async () => Array.from(document.querySelectorAll('label')).find(n => n.textContent === '结算记录')!.click())
  send.mockClear()
  await select(1, '30')
  expect(paths().sort()).toEqual(['publisher/settlements', 'sync/status'])
  expect(urls().every(u => u.searchParams.get('days') === '30')).toBe(true)
})

it('日均人数展示为整数，部分覆盖在卡片内只提示一次', async () => {
  send.mockImplementation(async () => reply({ state:'partial', message:'仅统计可用账号', value:1093.93, covered:1, total:2 }))
  await mount([mp])
  const card = document.querySelector('.an-card')!
  expect(card.querySelector('strong')?.textContent).toBe('1,094')
  expect(card.textContent).toContain('1/2')
  expect(card.textContent).not.toContain('仅统计可用账号')
})

it('公众号阅读来源按期累计人次，账号对比保留日均阅读人数', async () => {
  send.mockImplementation(async () => reply({ value: 200, items: [{ id: 'source', name: '渠道甲', values: { value: 200 } }] }))
  await mount([oa])
  await click('来源分析')
  expect(document.querySelector('.an-ring')?.textContent).toContain('200阅读人次')
  expect(document.querySelector('.an-lower thead')?.textContent).toContain('阅读人次')
  expect(document.body.textContent).toContain('日均阅读人数')
})

async function workspace(feed?: ReturnType<typeof syncEvents>) {
  const member = { permissions: [mp, ads], rows: accounts.slice(0, 2), denied: false }
  const space = { tenant_id: '10', name: '测试空间', status: 1, role: feed ? 'owner' : 'user' }
  const respond = (data: unknown) => Response.json({ code: 200, data })
  send.mockImplementation(async url => {
    if (feed && url.includes('/analytics/sync?')) return feed.response()
    if (feed && url.includes('/tenants/10/projects')) return respond({ items: [] })
    if (url === '/api/v1/auth/me') return respond({ account_id: '1', phone: '13800000000' })
    if (url === '/api/v1/tenants') return respond([space])
    if (url === '/api/v1/tenants/10') return respond({ ...space, permissions: member.permissions })
    if (url === '/api/v1/tenants/10/authorizers') return respond({ items: member.rows })
    if (url.includes('/analytics/')) {
      if (url.includes('/tenants/11/') || !member.permissions.length || member.denied || (url.includes('/publisher/') && !member.permissions.includes(ads)))
        return Response.json({ code: 403, subCode: 40301, message: '没有权限' })
      if (url.includes('/publisher/accounts/') && !member.rows.length) return Response.json({ code: 404, subCode: 40401, message: '资源不存在' })
      if (url.includes('/publisher/contributions')) return reply({ items: [{ name: '账号甲', appid: 'wx1', values: { income: 124 } }] })
      return reply({ value: 111 })
    }
    return new Promise(() => {})
  })
  const router = createMemoryRouter([{ path: '*', element: <WorkspaceApplication /> }], { initialEntries: ['/tenants/10/analytics'] })
  await act(async () => root.render(<RouterProvider router={router} />))
  await click('自营广告收益')
  send.mockClear()
  return member
}

it('切回窗口只在后台核对权限，原卡片和明细保留，范围改变后清除旧金额', async () => {
  const member = await workspace()
  const card = document.querySelector('.an-card strong')!
  expect(card).toBeTruthy()
  const respond = send.getMockImplementation()!
  let finish!: () => void
  send.mockImplementation((url, init) => url === '/api/v1/tenants/10'
    ? new Promise<Response>(resolve => { finish = () => resolve(respond(url, init)) }) : respond(url,init))
  await act(async () => { window.dispatchEvent(new Event('focus')) })
  expect(document.querySelector('.an-card strong')).toBe(card)
  expect(document.body.textContent).toContain('¥124.00')
  await act(async () => finish())
  expect(document.querySelector('.an-card strong')).toBe(card)
  expect(paths().filter(p => p.startsWith('publisher/'))).toEqual([])
  member.rows = []
  await act(async () => { window.dispatchEvent(new Event('focus')) })
  await act(async () => finish())
  expect(document.body.textContent).not.toContain('¥124.00')
})

it('无记录已查询，分母排除无权限账号，状态不报未完成', async () => {
  send.mockImplementation(async url => url.includes('/sync/status') ? reply({queried:7,covered:1,total:7}) : reply({value:0}))
  await mount([mp])
  const status = document.querySelector('.an-sync')!
  expect(status.textContent).toContain('已查询 7/7')
  expect(document.body.textContent).toContain('打开次数 0')
  expect(status.textContent).not.toMatch(/部分完成|数据齐全 1|空记录/)
})

it('切回工作台复查权限时保持手动同步流，权限未变时继续显示日期', async () => {
  const feed = syncEvents()
  await workspace(feed)
  await click('同步状态')
  await click('重新同步')
  await feed.send({type:'started',completed:0,total:2})
  await act(async () => { window.dispatchEvent(new Event('focus')) })
  expect(reviews()).toBe(1)
  const writes = send.mock.calls.filter(([, options]) => options.method === 'POST')
  expect(writes).toHaveLength(1)
  expect(writes[0][1].signal?.aborted).toBe(false)
  await feed.send({type:'progress',name:'甲账号',kind:'sources',begin:'2026-12-23',end:'2026-12-23',completed:1,total:2})
  expect(document.querySelector('[role=dialog]')?.textContent).toContain('2026-12-23')
  await feed.send({type:'done',completed:2,total:2})
  await feed.end()
})

const reviews = () => send.mock.calls.filter(([url]) => url === '/api/v1/tenants/10').length

it('工作台按信封撤销广告展示，合并并发失败，隔离其他空间', async () => {
  const member = await workspace()
  expect(document.body.textContent).toContain('¥124.00')
  await act(async () => { await expect(api('/tenants/11/analytics/publisher/metrics/income')).rejects.toMatchObject({ code: 403 }) })
  expect(reviews()).toBe(0)
  member.permissions = [mp]
  await click('账号甲')
  expect(reviews()).toBe(1)
  expect(document.querySelector('[role=dialog]')).toBeNull()
  expect(document.body.textContent).not.toContain('¥124.00')
  expect(document.body.textContent).not.toContain('自营广告收益')
  member.permissions = []
  await act(async () => { await expect(api('/tenants/10/analytics/trend')).rejects.toMatchObject({ code: 403 }) })
  expect(reviews()).toBe(2)
  expect(document.body.textContent).toContain('没有查看数据分析的权限')
})

it('被移交的账号收到 40401 后清除旧金额和明细', async () => {
  const member = await workspace()
  member.rows = []
  await click('账号甲')
  expect(reviews()).toBe(1)
  expect(document.querySelector('[role=dialog]')).toBeNull()
  expect(document.body.textContent).not.toContain('¥124.00')
})

it.each(['focus', 'refresh'])('在 %s 时重读权限，即便广告接口正常也清除已撤销的访问效率', async action => {
  const member = await workspace()
  member.permissions = [ads]
  if (action === 'focus') await act(async () => { window.dispatchEvent(new Event('focus')) })
  else await click('刷新')
  expect(reviews()).toBe(1)
  await click('账号甲')
  expect(paths()).not.toContain('publisher/efficiency')
  expect(document.body.textContent).not.toContain('访问效率')
})


it('权限与分配未变但持续拒绝时停止自动复查，允许手动重试', async () => {
  const member = await workspace()
  member.denied = true
  await click('账号甲')
  expect(reviews()).toBe(1)
  expect(document.body.textContent).toContain('重新核验权限')
  member.denied = false
  await click('重新核验权限')
  expect(reviews()).toBe(2)
  expect(document.body.textContent).toContain('工作空间总览')
})

it('同步完成重读洞察时不再保留上一版弹窗标题与描述', async () => {
  let running = true
  const feed = syncEvents()
  send.mockImplementation(async (url,init) => {
    if (url.includes('/sync/status') && new Headers(init.headers).get('Accept')==='text/event-stream') return feed.response()
    if (url.includes('/sync/status')) return reply({ running })
    if (running && url.includes('insights?')) return reply({ items: [{ kind:'ads', appid: 'wx1', rule:'traffic_income', title:'收入下降', description:'访问量增加' }] })
    return reply()
  })
  vi.useFakeTimers()
  try {
    await mount([mp,ads])
    await click('收入下降访问量增加')
    expect(document.querySelector('[role=dialog]')?.textContent).toContain('访问量增加')
    running = false
    await feed.send({type:'done'})
    await feed.end()
    expect(document.body.textContent).not.toContain('访问量增加')
    expect(document.querySelector('[role=dialog]')).toBeNull()
  } finally { vi.useRealTimers() }
})

it('自营入口始终独立于代运营开关，广告位清单单独读取', async () => {
  await mount([ads])
  expect(document.body.textContent).not.toContain('代运营收益')
  expect(paths()).toContain('publisher/metrics/income')
  expect(paths()).not.toContain('publisher/inventory')
  await act(async () => Array.from(document.querySelectorAll('label')).find(n => n.textContent === '广告位清单')!.click())
  expect(paths()).toContain('publisher/inventory')
  send.mockClear()
  await act(async () => Array.from(document.querySelectorAll('label')).find(n => n.textContent === '每日明细')!.click())
  expect(paths()).toEqual(['publisher/daily'])
  send.mockClear()
  await act(async () => root.render(<Analytics showAgencyAds workspace={{tenant_id:'10',role:'user',permissions:[ads],name:'空间',status:1}} accounts={accounts} projects={[]} />))
  await click('代运营收益')
  expect(paths()).toContain('ads/metrics/income')
  expect(paths()).not.toContain('ads/inventory')
  expect(document.body.textContent).not.toContain('广告位清单')
  expect(document.body.textContent).toContain('广告分账收入')
  send.mockClear()
  await mount([ads])
  expect(document.body.textContent).not.toContain('代运营收益')
  expect(paths()).toContain('publisher/metrics/income')
})

it('无可见账号时看板不显示权限不足或不完整',async()=>{
  send.mockImplementation(async () => reply({state:'empty',total:0,covered:0}))
  await mount([ads])
  expect(document.body.textContent).not.toMatch(/0\/0|未签约|不完整|部分完成/)
})
