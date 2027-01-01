// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { AccountTools } from './AccountTools'

const base = '/api/v1/tenants/42/authorizers/wx-target'
const path = `${base}/versions/9007199254740997/audits/9007199254740993/screenshots`
const version = {
  id: '9007199254740997', audit_id: '9007199254740993', stage: 'audit_fail', user_version: '1.2.0', user_desc: '',
  audited_at: '2026-12-01T00:00:00Z', created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z',
  committed_at: null, released_at: null, auto_release: false, auto_release_status: 'none', auto_release_error: '',
  audit_reason: '', audit_screenshot_count: 1,
}
const ready = (position: number, suffix = '') => ({ position, status: 'ready',
  preview_url: `https://images.invalid/preview/${position}${suffix}`, fetch_url: `https://images.invalid/file/${position}${suffix}` })
const ok = (data: unknown) => Response.json({ code: 200, data })
const results = (...items: unknown[]) => ok({ items })
const denied = () => Response.json({ code: 403, message: '无权查看截图' })
const read = vi.fn<(url: string, init: RequestInit) => Promise<Response>>()
let record: typeof version
let root: ReturnType<typeof createRoot>
const click = (element: HTMLElement) => act(async () => element.click())
const button = (text: string) => [...document.querySelectorAll('button')].find(b => b.textContent?.replace(/\s/g, '') === text)!
const thumb = () => document.querySelector<HTMLImageElement>('img[alt="审核截图 1"]')!
const dialog = () => document.querySelector('[role="dialog"]')
const preview = () => dialog()!.querySelector('img')!
const tick = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
const imageError = (image: HTMLImageElement) => act(async () => { image.dispatchEvent(new Event('error')) })

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const style = window.getComputedStyle
  vi.stubGlobal('getComputedStyle', (element: Element) => style(element))
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
  record = { ...version }
  read.mockReset().mockImplementation(async () => results(ready(1)))
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (url.endsWith('/slots')) return ok({ trial: record, auditing: null, approved: null, released: null })
    if (/\/(versions|audits)\?/.test(url)) return ok({ items: [record], total: 1 })
    return read(url, init)
  })
  root = createRoot(document.body.appendChild(document.createElement('div')))
})

afterEach(async () => {
  await act(() => root.unmount())
  document.body.replaceChildren()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

async function show(section: 'versions' | 'audits' = 'versions', appid = 'wx-target', permissions: string[] = [], revision = 0) {
  await act(async () => root.render(<MemoryRouter><AccountTools workspace={{
    tenant_id: '42', role: 'user', name: '工作空间', status: 1, permissions,
  }} appid={appid} section={section} autoRelease={{ revision, saving: false, save: vi.fn() }} /></MemoryRouter>))
}

function expectWrite(index: number, url: string) {
  const [target, options] = read.mock.calls[index]
  expect(target).toBe(url)
  expect(options).toMatchObject({ method: 'POST', credentials: 'same-origin', body: '{}' })
  expect(new Headers(options.headers).get('X-Workspace-Request')).toBe('1')
  expect(new Headers(options.headers).get('Content-Type')).toBe('application/json')
}

it('无权或无图时卡片和两张表都不显示截图，不解析素材 ID 或原因里的图片', async () => {
  record = { ...version, audit_screenshot_count: 0, audit_reason: '<b>类目不符</b><img src="https://images.invalid/untrusted">' }
  for (const section of ['versions', 'audits'] as const) {
    await show(section)
    expect(document.body.textContent).not.toContain('审核截图')
    expect(document.querySelector('img')).toBeNull()
  }
  expect(read).not.toHaveBeenCalled()
})

it.each(['', '请补充服务类目资质'])('版本记录仅通过查看原因展示截图和已有文字「%s」，体验版卡片直接加载', async reason => {
  record.audit_reason = reason
  await show()
  expect(document.querySelector('.account-version-slot img')?.getAttribute('src')).toBe(ready(1).preview_url)
  expect(document.querySelector('tbody')?.textContent).not.toContain('暂无驳回原因')
  expect(document.querySelector('tbody')?.textContent).not.toContain('审核截图')
  expect(read).toHaveBeenCalledTimes(1)
  expectWrite(0, `${path}/ensure`)
  await click(button('查看原因'))
  expect(dialog()?.querySelector('.account-audit-reason')?.textContent).toBe(reason || undefined)
  expect(dialog()?.querySelector('img')?.getAttribute('src')).toBe(ready(1).preview_url)
  expectWrite(1, `${path}/ensure`)
  await click(button('关闭'))
  expect(read.mock.calls[1][1].signal?.aborted).toBe(true)
})

it('审核记录纯图按数量展开，单图失败仍可看另一张，按原位置重试', async () => {
  record.audit_screenshot_count = 2
  read.mockResolvedValueOnce(results({ position: 1, status: 'failed' }, ready(2)))
    .mockResolvedValueOnce(results(ready(1), ready(2)))
  await show('audits')
  expect(document.querySelector('tbody td:last-child')?.textContent).toBe('审核截图（2）')
  expect(read).not.toHaveBeenCalled()
  await click(button('审核截图（2）'))
  expect(document.body.textContent).toContain('获取失败')
  await click(document.querySelector('tbody img')!)
  expect(preview().src).toBe(ready(2).preview_url)
  expect(button('上一张')).toBeUndefined()
  expect(button('下一张')).toBeUndefined()
  await click(button('关闭'))
  await click(button('重试'))
  expectWrite(1, `${path}/1/retry`)
  expect([...document.querySelectorAll('tbody img')].map(img => img.getAttribute('src'))).toEqual([ready(1).preview_url, ready(2).preview_url])
})

it('就绪图签发失败不影响其他图，每次手动重试只 GET 本地状态', async () => {
  record.audit_screenshot_count = 2
  const unsigned = { position: 1, status: 'ready' }
  read.mockResolvedValueOnce(results(unsigned, ready(2))).mockResolvedValueOnce(results(unsigned, ready(2)))
    .mockResolvedValueOnce(results(ready(1), ready(2)))
  await show()
  for (let attempt = 0; attempt < 2; attempt++) {
    expect(thumb()).toBeNull()
    expect(document.querySelector('.account-version-slot img')?.getAttribute('src')).toBe(ready(2).preview_url)
    await click(button('重试'))
  }
  expect(read.mock.calls.map(([url, init]) => [url, init.method ?? 'GET'])).toEqual([[`${path}/ensure`, 'POST'], [path, 'GET'], [path, 'GET']])
  expect(thumb().src).toBe(ready(1).preview_url)
})

it.each(['thumbnail', 'preview'])('%s 续签加载成功后可再次续签，连续失败不循环', async kind => {
  read.mockResolvedValueOnce(results(ready(1))).mockResolvedValueOnce(results(ready(1, '-a')))
    .mockResolvedValueOnce(results(ready(1, '-b')))
  await show()
  const image = kind === 'preview' ? preview : thumb
  if (kind === 'preview') await click(thumb())
  await imageError(image())
  expect(image().src).toBe(ready(1, '-a').preview_url)
  await act(async () => { image().dispatchEvent(new Event('load')) })
  await imageError(image())
  expect(read).toHaveBeenCalledTimes(3)
  expect(image().src).toBe(ready(1, '-b').preview_url)
  await imageError(image())
  expect(thumb()).toBeNull()
  expect(read.mock.calls.map(([url]) => url)).toEqual([`${path}/ensure`, path, path])
})

it('缩略图成功不能解除预览连续失败的限制', async () => {
  await show()
  await click(thumb())
  await imageError(preview())
  await act(async () => { thumb().dispatchEvent(new Event('load')) })
  await imageError(preview())
  expect(dialog()).toBeNull()
  expect(read).toHaveBeenCalledTimes(2)
})

it('缩略图续签后首次打开的预览可独立续签', async () => {
  await show()
  await imageError(thumb())
  await click(thumb())
  await imageError(preview())
  expect(read).toHaveBeenCalledTimes(3)
  expect(dialog()).not.toBeNull()
})

it('仅每两秒读取本地状态，30 秒停止，手动刷新后收起取消轮询', async () => {
  vi.useFakeTimers()
  read.mockImplementation(async () => results({ position: 1, status: 'pending' }))
  await show('audits')
  await click(button('审核截图（1）'))
  expect(document.body.textContent).toContain('获取中')
  await tick(1999)
  expect(read).toHaveBeenCalledTimes(1)
  await tick(1)
  expect(read).toHaveBeenCalledTimes(2)
  await tick(28_000)
  expect(button('刷新')).toBeDefined()
  const total = read.mock.calls.length
  expect(total).toBeGreaterThanOrEqual(15)
  expect(total).toBeLessThanOrEqual(16)
  await tick(5000)
  expect(read).toHaveBeenCalledTimes(total)
  await click(button('刷新'))
  expect(read).toHaveBeenCalledTimes(total + 1)
  await click(button('审核截图（1）'))
  await tick(5000)
  expect(read).toHaveBeenCalledTimes(total + 1)
  for (const [url, init] of read.mock.calls.slice(1)) {
    expect(url).toBe(path)
    expect(init.method ?? 'GET').toBe('GET')
  }
})

it('切换账号、成员权限或审核单均丢弃旧请求及预览', async () => {
  let finish!: (response: Response) => void
  read.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  await show()
  await show('versions', 'wx-next')
  expect(read.mock.calls[0][1].signal?.aborted).toBe(true)
  await act(async () => finish(results(ready(1, '-stale'))))
  expect(thumb().src).toBe(ready(1).preview_url)
  await click(thumb())
  record.audit_screenshot_count = 0
  await show('versions', 'wx-next', ['mp.audit'])
  expect(dialog()).toBeNull()
  expect(thumb()).toBeNull()
  record = { ...version, audit_id: '9007199254740995' }
  await show('versions', 'wx-next', ['mp.audit'], 1)
  expect(read.mock.calls.at(-1)?.[0]).toContain('/wx-next/versions/9007199254740997/audits/9007199254740995/screenshots/ensure')
})

it('缩略图和预览签名错误只刷新一次，再失败不重复请求', async () => {
  read.mockResolvedValueOnce(results(ready(1))).mockResolvedValueOnce(results(ready(1, '-new')))
  await show()
  await click(thumb())
  await imageError(preview())
  expect(preview().src).toBe(ready(1, '-new').preview_url)
  expect(thumb().src).toBe(ready(1, '-new').preview_url)
  await imageError(thumb())
  expect(read.mock.calls.map(([url]) => url)).toEqual([`${path}/ensure`, path])
  expect(document.body.textContent).toContain('获取失败')
})

it('预览与缩略图同时报错只触发一次续签，仍可打开新图', async () => {
  read.mockResolvedValueOnce(results(ready(1))).mockResolvedValueOnce(results(ready(1, '-new')))
  await show()
  await click(thumb())
  await act(async () => {
    preview().dispatchEvent(new Event('error'))
    thumb().dispatchEvent(new Event('error'))
  })
  expect(read.mock.calls.map(([url]) => url)).toEqual([`${path}/ensure`, path])
  expect(dialog()).not.toBeNull()
  expect(thumb()?.src).toBe(ready(1, '-new').preview_url)
})

it('预览跟随原位置而非就绪数组下标，撤权后清空所有图片', async () => {
  vi.useFakeTimers()
  record.audit_screenshot_count = 2
  read.mockResolvedValueOnce(results({ position: 1, status: 'pending' }, ready(2)))
    .mockResolvedValueOnce(results(ready(1), ready(2))).mockResolvedValueOnce(denied())
  await show()
  await click(document.querySelector('.account-version-slot img')!)
  await tick(2000)
  expect(preview().src).toBe(ready(2).preview_url)
  await imageError(preview())
  expect(dialog()).toBeNull()
  expect(document.querySelector('img')).toBeNull()
})

it('换图重置缩放，下载当前图片，签名失效重取一次并释放 Blob URL', async () => {
  vi.useFakeTimers()
  record.audit_screenshot_count = 2
  read.mockResolvedValueOnce(results(ready(1), ready(2))).mockResolvedValueOnce(new Response(null, { status: 403 }))
    .mockResolvedValueOnce(results(ready(1), ready(2, '-new')))
    .mockResolvedValueOnce(new Response('image', { headers: { 'Content-Type': 'image/png' } }))
  const clicked = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  const release = vi.fn()
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL = () => 'blob:download'
    static revokeObjectURL = release
  })
  await show()
  await click(thumb())
  const original = preview().style.cssText
  await click(button('放大'))
  expect(preview().style.cssText).not.toBe(original)
  await click(button('下一张'))
  expect(preview().style.cssText).toBe(original)
  expect(preview().src).toBe(ready(2).preview_url)
  await click(button('下载'))
  expect(read.mock.calls.slice(1).map(([url]) => url)).toEqual([ready(2).fetch_url, path, ready(2, '-new').fetch_url])
  for (const index of [1, 3]) expect(read.mock.calls[index][1]).toMatchObject({ credentials: 'omit', redirect: 'error' })
  expect(clicked.mock.instances[0]).toMatchObject({ href: 'blob:download', download: expect.stringContaining('2.png') })
  await tick(1000)
  expect(release).toHaveBeenCalledWith('blob:download')
  await click(button('上一张'))
  expect(preview().src).toBe(ready(1).preview_url)
})

it('同一审核单双入口撤权时关闭另一处的预览，取消下载和轮询，丢弃迟到响应', async () => {
  vi.useFakeTimers()
  record.audit_screenshot_count = 2
  let download!: (response: Response) => void
  let poll!: (response: Response) => void
  read.mockResolvedValueOnce(results(ready(1), ready(2)))
    .mockResolvedValueOnce(results(ready(1), { position: 2, status: 'pending' }))
    .mockImplementationOnce(() => new Promise(resolve => { download = resolve }))
    .mockImplementationOnce(() => new Promise(resolve => { poll = resolve }))
    .mockResolvedValueOnce(denied())
  const clicked = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  await show()
  await click(button('查看原因'))
  await click(dialog()!.querySelector('img')!)
  await click(button('下载'))
  await tick(2000)
  await imageError(document.querySelector('.account-version-slot img')!)
  expect(document.querySelectorAll('[role="dialog"]')).toHaveLength(1)
  expect(dialog()?.textContent).toContain('无权查看截图')
  expect(document.querySelector('img')).toBeNull()
  expect(read.mock.calls[2][1].signal?.aborted).toBe(true)
  expect(read.mock.calls[3][1].signal?.aborted).toBe(true)
  await act(async () => {
    download(new Response('image', { headers: { 'Content-Type': 'image/png' } }))
    poll(results(ready(1), ready(2)))
  })
  expect(clicked).not.toHaveBeenCalled()
  expect(document.querySelector('img')).toBeNull()
  expect(document.querySelector('.account-version-slot')?.textContent).toContain('无权查看截图')
})

it.each(['network', '500'])('预览续签失败 %s 关闭损坏的预览，只重试该图的签名', async failure => {
  record.audit_screenshot_count = 2
  read.mockResolvedValueOnce(results(ready(1), ready(2)))
  if (failure === 'network') read.mockRejectedValueOnce(new TypeError('network'))
  else read.mockResolvedValueOnce(Response.json({ code: 500, message: '读取审核截图失败' }))
  read.mockRejectedValueOnce(new TypeError('retry failed')).mockResolvedValueOnce(results(ready(1, '-new'), ready(2)))
  await show()
  await click(thumb())
  await imageError(preview())
  expect(dialog()).toBeNull()
  expect(thumb()).toBeNull()
  expect(document.querySelector('.account-version-slot img')?.getAttribute('src')).toBe(ready(2).preview_url)
  await click(button('重试'))
  expect(thumb()).toBeNull()
  await click(button('重试'))
  expect(thumb().src).toBe(ready(1, '-new').preview_url)
  expect(read.mock.calls.map(([url]) => url)).toEqual([`${path}/ensure`, path, path, path])
})

it('下载续签被拒绝时停止在途轮询，旧响应不能恢复已撤权的图片', async () => {
  vi.useFakeTimers()
  let finish!: (response: Response) => void
  record.audit_screenshot_count = 2
  read.mockResolvedValueOnce(results(ready(1), { position: 2, status: 'pending' }))
    .mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    .mockResolvedValueOnce(new Response(null, { status: 403 })).mockResolvedValueOnce(denied())
  await show()
  await click(thumb())
  await tick(2000)
  await click(button('下载'))
  expect(dialog()).toBeNull()
  expect(read.mock.calls[1][1].signal?.aborted).toBe(true)
  await act(async () => finish(results(ready(1), ready(2))))
  expect(document.querySelector('img')).toBeNull()
  expect(document.body.textContent).toContain('无权查看截图')
})

it('续签返回相同地址仍重试一次，避免停留在损坏的图片上', async () => {
  await show()
  const stale = thumb()
  await imageError(stale)
  expect(thumb()).not.toBe(stale)
  await imageError(thumb())
  expect(thumb()).toBeNull()
  expect(button('重试')).toBeDefined()
  expect(read).toHaveBeenCalledTimes(2)
})

it('关闭预览后取消下载，迟到的文件不会触发保存或续签', async () => {
  let finish!: (response: Response) => void
  read.mockResolvedValueOnce(results(ready(1))).mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  const clicked = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  await show()
  await click(thumb())
  await click(button('下载'))
  await click(button('关闭'))
  expect(read.mock.calls[1][1].signal?.aborted).toBe(true)
  await act(async () => finish(new Response('image', { headers: { 'Content-Type': 'image/png' } })))
  expect(clicked).not.toHaveBeenCalled()
  expect(read).toHaveBeenCalledTimes(2)
})
