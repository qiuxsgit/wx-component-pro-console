// @vitest-environment jsdom
import { Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import type { ChatRequest } from '../../lib/officialAi'
import { AiWriting } from './AiWriting'
import { useAiEditing } from './useAiEditing'

const task = { type: 'questions', task_id: 'original', questions: [{ id: 'a', kind: 'access', text: '提供项目截图？' }] }
function stream(result: object) {
  const events = [result, { type: 'credit_result', credit: { enabled: true, status: 'settled', points: '3' } }, { type: 'done' }]
  return new Response(events.map(event => 'data: ' + JSON.stringify(event) + '\n\n').join(''), { headers: { 'Content-Type': 'text/event-stream' } })
}

afterEach(() => vi.unstubAllGlobals())

async function setup(mode: 'disabled' | 'picker' | 'failed' | 'default' = 'default') {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  HTMLElement.prototype.scrollIntoView = vi.fn()
  Range.prototype.getClientRects = vi.fn().mockReturnValue([])
  Range.prototype.getBoundingClientRect = () => new DOMRect()
  const editor = new Editor({ extensions: [StarterKit], content: '<p>已有正文</p>' })
  const requests: ChatRequest[] = []
  const fetch = vi.fn(async (url: string, init: RequestInit) => {
    if (url.endsWith('/ai')) {
      requests.push(JSON.parse(init.body as string))
      if (mode === 'failed' && requests.length === 1) return stream({ type: 'action', skill: 'review', instruction: '项目内的隐含事实' })
      if (mode === 'failed' && requests.length === 2) return Response.json({ code: 502, message: '技能失败' })
      if (mode === 'disabled') return requests.length === 1 ?
        Response.json({ code: 503, message: '对话 Agent 暂未启用，可手动选择技能' }) : stream({ type: 'review', issues: [] })
      return stream(requests.length === 1 ? task : { type: 'reply', text: '完成回答' })
    }
    const items = url.endsWith('/nodes') ? [{ id: '5', parent_id: '0', name: '截图.png', kind: 'image' }] :
      [{ id: '123', name: '下单前' }, { id: '456', name: '规范' }]
    return Response.json({ code: 200, data: { items } })
  })
  vi.stubGlobal('fetch', fetch)
  const root = createRoot(document.body)
  let editing!: ReturnType<typeof useAiEditing>
  type Settings = Partial<ChatRequest['settings']>
  function Harness({ title, settings, cover, locked }: { title: string; settings: Settings; cover: string; locked: boolean }) {
    const ai = useAiEditing({ editor, path: '/content', locked: false, platform: true, onCreditActivity: vi.fn() })
    editing = ai
    return <AiWriting path="/content" tid="1" article="9" title={title} editor={editor} ai={ai} locked={locked} platform cover={cover}
      settings={{ comments: 'off', has_cover: true, ...settings }} onSettings={vi.fn()} onChatImage={vi.fn()} onCompose={vi.fn()}
      locateTitle={vi.fn()} caretPopupVisible={false} />
  }
  const render = (title: string, settings: Settings = {}, cover = '封面1', locked = false) =>
    act(async () => root.render(<Harness title={title} settings={settings} cover={cover} locked={locked} />))
  const click = async (label: string) => {
    const item = Array.from(document.querySelectorAll<HTMLElement>('button,input')).find(el =>
      el.getAttribute('aria-label') === label || el.textContent?.replaceAll(' ', '') === label || el.getAttribute('value') === label)
    expect(item, label).toBeTruthy()
    await act(async () => item!.click())
  }
  const close = () => act(() => { root.unmount(); editor.destroy() })
  await render('标题')
  await click('审稿')
  if (mode === 'failed') {
    await click('@资料')
    await click('规范整个项目')
  }
  if (mode === 'picker') {
    await click('@资料')
    await click('浏览/')
    await click('截图.png图片')
    await click('@资料')
    await click('规范整个项目')
  }
  await click('发送')
  return { click, render, close, requests, fetch, retry: () => act(async () => editing.retry('标题')) }
}

it('手选审稿暂停，授权后用原请求恢复，不重复用户消息，撤销后不再引用', async () => {
  const { click, close, requests } = await setup()
  expect(requests[0]).toMatchObject({ operation: 'chat', skills: ['review'], assistant: { article: '9', manual: 'review' } })
  await click('allow')
  await act(async () => document.querySelector<HTMLElement>('.oa-access-list [role=option]')!.click())
  await click('提交回答')
  expect(requests[1]).toEqual({ ...requests[0], assistant: { ...requests[0].assistant, task_id: 'original',
    refs: [{ project_id: '123', node_id: '0' }], answers: [{ id: 'a', selected: ['allow'] }] } })
  expect(document.querySelectorAll('.oa-chat-user')).toHaveLength(1)
  expect(document.body.textContent).toContain('完成回答')
  await click('撤销下单前')
  await click('/技能')
  await act(async () => Array.from(document.querySelectorAll<HTMLElement>('.oa-skill-menu button')).find(el => el.textContent?.includes('审稿'))!.click())
  await click('发送')
  expect(requests[2].assistant?.refs ?? []).toEqual([])
  expect(requests[2].history).toEqual([])
  expect(requests[2].assistant?.revision).toBe(requests[0].assistant?.revision)
  await click('清空对话')
  await click('审稿')
  await click('发送')
  expect(requests[3].assistant?.conversation).not.toBe(requests[0].assistant?.conversation)
  expect(requests[3].history).toEqual([])
  close()
})

it('修改标题后禁止恢复，取消会删除待回答任务', async () => {
  const { click, render, close, requests, fetch } = await setup()
  await click('deny')
  await render('新标题')
  await click('提交回答')
  expect(requests).toHaveLength(1)
  expect(document.body.textContent).toContain('文章已修改')
  await click('取消任务')
  expect(fetch).toHaveBeenCalledWith('/api/v1/content/ai/questions/original', expect.objectContaining({ method: 'DELETE' }))
  close()
})

it('对话角色停用且没有引用时继续执行手选技能', async () => {
  const { requests, close } = await setup('disabled')
  expect(requests.map(request => request.operation)).toEqual(['chat', 'review'])
  expect(document.body.textContent).toContain('未发现需要修改的问题')
  close()
})

it('从输入框逐级浏览选取文件及其他项目，拒绝扩大授权后只发送原 ID', async () => {
  const { requests, click, close } = await setup('picker')
  const refs = [{ project_id: '123', node_id: '5' }, { project_id: '456', node_id: '0' }]
  expect(requests[0].assistant?.refs).toEqual(refs)
  expect(requests[0].instruction).toBe('')
  await click('deny')
  await click('提交回答')
  expect(requests[1].assistant?.refs).toEqual(refs)
  expect(requests[1].assistant?.answers).toEqual([{ id: 'a', selected: ['deny'] }])
  close()
})

it('使用项目事实的技能失败后，撤权再调用共用重试入口不会重放指令', async () => {
  const { retry, click, close, requests } = await setup('failed')
  expect(requests[1].instruction).toBe('项目内的隐含事实')
  await click('撤销规范')
  await retry()
  expect(requests).toHaveLength(2)
  expect(document.body.textContent).toContain('重新发起')
  expect(document.body.textContent).not.toContain('重试')
  close()
})

it.each([
  [{ digest: '新摘要' }, '封面1'], [{ content_source_url: 'https://example.org' }, '封面1'],
  [{ comments: 'fans' }, '封面1'], [{}, '封面2'],
] as const)('待回答期间发布设置或封面变化禁止使用旧任务覆盖 %#', async (settings, cover) => {
  const { requests, render, click, close } = await setup()
  await click('deny')
  await render('标题', settings, cover)
  await click('提交回答')
  expect(requests).toHaveLength(1)
  expect(document.body.textContent).toContain('重新发送')
  close()
})

it('提交期间授权列表不能继续增删资料', async () => {
  const { click, render, close } = await setup()
  await click('allow')
  await click('规范整个项目')
  await render('标题', {}, '封面1', true)
  await click('移除')
  await click('下单前整个项目')
  expect(document.body.textContent).toContain('@规范')
  expect(document.body.textContent).not.toContain('@下单前')
  close()
})
