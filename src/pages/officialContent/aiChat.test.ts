import { afterEach, expect, it, vi } from 'vitest'
import { runChat, totalPoints, type ChatRequest } from './aiChat'

afterEach(() => vi.unstubAllGlobals())

const request: ChatRequest = { operation: 'chat', instruction: '改', skills: ['rewrite'], history: [] }
const action = { type: 'action', skill: 'rewrite', instruction: '改短' }
const settled = { enabled: true, status: 'settled', points: '7' } as const
const result = { type: 'credit_result', credit: settled }
const done = { type: 'done' }
const signal = new AbortController().signal

function stream(...events: unknown[]) {
  const fetch = vi.fn().mockResolvedValue(new Response(events.map(event => 'data: ' + JSON.stringify(event) + '\n\n').join(''), {
    headers: { 'Content-Type': 'text/event-stream' },
  }))
  vi.stubGlobal('fetch', fetch)
  return fetch
}

it('按 Unicode 字符保留最近的完整对话，优先保留本轮正文', async () => {
  const fetch = stream(action, result, done)
  const recent = { user: '新', reply: '🌸' }
  const history = [{ user: '早', reply: '旧' }, recent]
  const blocks = [{ id: 1, kind: 'paragraph', text: '文'.repeat(32765) }]
  const onCredit = vi.fn()
  await expect(runChat('/content', { ...request, blocks, history }, signal, onCredit)).resolves.toEqual(action)
  expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ ...request, blocks, history: [recent] })
  expect(onCredit).toHaveBeenCalledWith(settled)
  expect(history).toHaveLength(2)
})

it('当轮超限时不发送', async () => {
  const fetch = stream()
  await expect(runChat('/content', { ...request, selection: '字'.repeat(32768) }, signal, vi.fn())).rejects.toThrow('缩小')
  expect(fetch).not.toHaveBeenCalled()
})

it.each(['reply', 'clarify'])('支持不计费的 %s', async type => {
  const reply = { type, text: '你好' }
  stream(reply, { type: 'credit_result', credit: { enabled: false, status: 'disabled', points: null } }, done)
  await expect(runChat('/content', request, signal, vi.fn())).resolves.toEqual(reply)
})

it.each([
  [action, result], [action, done], [result, done], [action, action, result, done],
  [{ ...action, skill: 'write' }, result, done], [{ type: 'reply', text: ' ' }, result, done],
  [action, { type: 'credit_result', credit: { ...settled, status: 'pending_review' } }, done],
  [action, result, done, action],
])('异常流不得启动技能 %#', async (...events) => {
  stream(...events)
  await expect(runChat('/content', request, signal, vi.fn())).rejects.toThrow()
})

it('保留对话停用提示', async () => {
  stream({ type: 'credit_result', credit: { ...settled, status: 'failed', points: null } },
    { type: 'error', stage: 'chat', code: 'disabled', message: '请手动选择技能' })
  await expect(runChat('/content', request, signal, vi.fn())).rejects.toThrow('请手动选择技能')
})

it('只汇总已经结算的点数', () => {
  const estimate = { ...settled, status: 'estimated' } as const
  expect(totalPoints(undefined, estimate)).toBeUndefined()
  expect(totalPoints(estimate, settled, { ...settled, points: '9007199254740993' })).toBe('9007199254741000')
})

it('does not clear the draft before the current turn passes validation', async () => {
  stream()
  const send = vi.fn()
  await expect(runChat('/content', { ...request, instruction: '文'.repeat(32769) }, signal, vi.fn(), send)).rejects.toThrow('缩小')
  expect(send).not.toHaveBeenCalled()
  stream(action, result, done)
  await runChat('/content', request, signal, vi.fn(), send)
  expect(send).toHaveBeenCalledOnce()
})

const settingsRequest: ChatRequest = { ...request, platform: true, skills: ['image'], settings: { digest: '旧摘要', comments: 'off', has_cover: false } }
const settings = { type: 'settings', digest: '记下第一笔', comments: 'fans', content_source_url: 'https://example.org/a', cover_prompt: '手绘账本' }

it('结算后一次返回文章设置，保留显式清空字段', async () => {
  for (const change of [settings, { type: 'settings', digest: '', content_source_url: '' }]) {
    stream(change, result, done)
    await expect(runChat('/content', settingsRequest, signal, vi.fn())).resolves.toEqual(change)
  }
})

it('忽略未授权的封面、无效设置和未结算的变更', async () => {
  for (const change of [{ ...settings, comments: 'friends' }, { ...settings, digest: null }, { ...settings, content_source_url: 'javascript:alert(1)' },
    { type: 'settings' }, { type: 'settings', cover_prompt: ' ' }, { ...settings, digest: '字'.repeat(129) }]) {
    stream(change, result, done)
    await expect(runChat('/content', settingsRequest, signal, vi.fn())).rejects.toThrow()
  }
  stream(settings, result, done)
  await expect(runChat('/content', { ...settingsRequest, platform: false }, signal, vi.fn())).rejects.toThrow()
  stream(settings, done)
  await expect(runChat('/content', settingsRequest, signal, vi.fn())).rejects.toThrow()
})

it('对调已有图片只需对话结算，不需要生图技能', async () => {
  const swap = { type: 'image_edit', mode: 'swap', source: 0, target: 2 }
  const blocks = [{ id: 0, kind: 'image', text: '' }, { id: 1, kind: 'paragraph', text: '▲「统计」页面' }, { id: 2, kind: 'image', text: '' }]
  stream(swap, result, done)
  await expect(runChat('/content', { ...request, blocks }, signal, vi.fn())).resolves.toEqual(swap)
  stream(swap, done)
  await expect(runChat('/content', { ...request, blocks }, signal, vi.fn())).rejects.toThrow('结算')
  for (const edit of [{ ...swap, mode: 'delete' }, { ...swap, source: '0' }, { ...swap, target: -1 }]) {
    stream(edit, result, done)
    await expect(runChat('/content', { ...request, blocks }, signal, vi.fn())).rejects.toThrow()
  }
})

it('只有本轮允许用附件替换时才接受换图指令', async () => {
  const edit = { type: 'image_edit', mode: 'replace', source: 0 }
  const blocks = [{ id: 0, kind: 'image', text: '' }]
  stream(edit, result, done)
  await expect(runChat('/content', { ...request, blocks, can_replace_image: true }, signal, vi.fn())).resolves.toEqual(edit)
  stream(edit, result, done)
  await expect(runChat('/content', { ...request, blocks }, signal, vi.fn())).rejects.toThrow()
})

it('截图删除需本轮允许、流结束且结算成功，保留第零块', async () => {
  const edit = { type: 'delete_text', block: 0, quote: '后台操作提示' }
  const req = { ...request, instruction: '去掉这段内容', can_delete_text: true,
    image_previews: ['data:image/jpeg;base64,abc'], blocks: [{ id: 0, kind: 'paragraph', text: edit.quote }] }
  const fetch = stream(edit, result, done)
  await expect(runChat('/content', req, signal, vi.fn())).resolves.toEqual(edit)
  expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual(req)
  stream(edit, result, done)
  await expect(runChat('/content', request, signal, vi.fn())).rejects.toThrow()
  for (const events of [[edit, done], [edit, result], [edit, edit, result, done],
    [{ ...edit, block: -1 }, result, done], [{ ...edit, quote: '' }, result, done]]) {
    stream(...events)
    await expect(runChat('/content', req, signal, vi.fn())).rejects.toThrow()
  }
})

it('逐条报告资料，结算后交付反问或配图', async () => {
  const questions = { type: 'questions', task_id: 't', questions: [{ id: 'q', kind: 'access', text: '需要截图' }] }
  const read = vi.fn()
  stream({ type: 'material', text: '说明.md' }, questions, result, done)
  await expect(runChat('/content', request, signal, vi.fn(), vi.fn(), read)).resolves.toEqual(questions)
  expect(read).toHaveBeenCalledWith('说明.md')
  const write = { ...action, skill: 'write', images: [{ project_id: '1', node_id: '2', version: 3, after_paragraph: 1 }] }
  stream(write, result, done)
  await expect(runChat('/content', { ...request, skills: ['write'] }, signal, vi.fn())).resolves.toEqual(write)
})

it('裁剪历史时计入助手元数据，恢复后不因新增回答二次裁剪', async () => {
  const history = [{ user: '先前', reply: '旧'.repeat(32750) }, { user: '本次', reply: '新' }]
  const assistant = { conversation: '会话', article: '篇目', revision: '版本' }
  const send = vi.fn()
  stream(action, result, done)
  await runChat('/content', { ...request, assistant, history }, signal, vi.fn(), send)
  const sent = send.mock.calls[0][0] as ChatRequest
  expect(sent.history).toEqual(history.slice(1))
  const resumed = { ...sent, assistant: { ...assistant, task_id: 'task', answers: [{ id: 'q', text: '确认' }] } }
  const fetch = stream(action, result, done)
  await runChat('/content', resumed, signal, vi.fn())
  expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual(resumed)
})
