import { afterEach, expect, it, vi } from 'vitest'
import { runOfficialAI, runOfficialChat, type AIEvent } from './officialAi'

afterEach(() => vi.unstubAllGlobals())

it('opts in to reasoning events and dispatches them separately from generated text', async () => {
  const payload = [
    { type: 'reasoning', text: '第一行\n第二行' },
    { type: 'delta', text: '正文' },
    { type: 'done' },
  ]
  const fetch = vi.fn().mockResolvedValue(new Response(payload.map(event => `data: ${JSON.stringify(event)}\n\n`).join(''), {
    headers: { 'Content-Type': 'text/event-stream' },
  }))
  vi.stubGlobal('fetch', fetch)
  const events: AIEvent[] = []
  await runOfficialAI('/content', { operation: 'write' }, new AbortController().signal, event => events.push(event))
  expect(events).toEqual(payload)
  expect(fetch.mock.calls[0][1].headers.get('X-AI-Reasoning')).toBe('1')
})

it('delivers a split SSE text chunk before the server sends the remainder', async () => {
  const { readable, writable } = new TransformStream<Uint8Array>()
  const writer = writable.getWriter()
  const fetch = vi.fn().mockResolvedValue(new Response(readable, { headers: { 'Content-Type': 'text/event-stream' } }))
  vi.stubGlobal('fetch', fetch)
  const events: AIEvent[] = []
  let notifyFirst!: (event: AIEvent) => void
  const first = new Promise<AIEvent>(resolve => { notifyFirst = resolve })
  const run = runOfficialAI('/content', { operation: 'continue' }, new AbortController().signal, event => {
    events.push(event)
    notifyFirst(event)
  })
  const initial = new TextEncoder().encode('data: {"type":"delta","text":"第"}\n\n')
  const interrupted = run.then(() => { throw new Error('Unexpected EOF') })
  await Promise.race([writer.write(initial.slice(0, -6)), interrupted])
  await Promise.race([writer.write(initial.slice(-6)), interrupted])
  await expect(Promise.race([first, interrupted])).resolves.toEqual({ type: 'delta', text: '第' })
  await writer.write(new TextEncoder().encode('data: {"type":"delta","text":"一句"}\n\ndata: {"type":"done"}\n\n'))
  await writer.close()
  await run
  expect(events).toEqual([{ type: 'delta', text: '第' }, { type: 'delta', text: '一句' }, { type: 'done' }])
  expect(fetch.mock.calls[0][1].headers.get('Accept')).toBe('text/event-stream')
})

it('decodes split UTF-8 and rejects streams without a terminal event', async () => {
  const headers = { 'Content-Type': 'application/x-ndjson; charset=utf-8' }
  const bytes = new TextEncoder().encode('{"type":"paragraph","text":"正文"}\n{"type":"heartbeat"}\n')
  const stream = new ReadableStream<Uint8Array>({ start(controller) {
    for (const byte of bytes) controller.enqueue(new Uint8Array([byte]))
    controller.close()
  } })
  const fetch = vi.fn().mockResolvedValue(new Response(stream, { headers }))
  vi.stubGlobal('fetch', fetch)
  const events: AIEvent[] = []
  const signal = new AbortController().signal
  await expect(runOfficialAI('/tenants/1/authorizers/a/content', { operation: 'write', instruction: '写稿' }, signal, event => events.push(event))).rejects.toThrow('AI 连接已中断')
  expect(events).toEqual([{ type: 'paragraph', text: '正文' }])
  expect(fetch.mock.calls[0][1].signal).toBe(signal)
  expect(fetch.mock.calls[0][1].headers.get('X-Workspace-Request')).toBe('1')
  expect(fetch.mock.calls[0][1].headers.get('X-AI-Run-ID')).toMatch(/^[0-9a-f-]{36}$/)
  expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ operation: 'write', instruction: '写稿' })
})

it('handles authorization errors in the normal HTTP 200 envelope', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ code: 403, subCode: 40301, message: '没有编辑权限' })))
  await expect(runOfficialAI('/content', { operation: 'review' }, new AbortController().signal, vi.fn())).rejects.toMatchObject({ code: 403, subCode: 40301 })
})

it('delivers compose metadata separately without interpreting it as正文', async () => {
  const payload = [
    { type: 'delta', text: '正文已经写入' },
    { type: 'compose', title: '下单前', digest: '首篇推广', image_hint: '桌面上的手机' },
    { type: 'done' },
  ]
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(payload.map(event => `data: ${JSON.stringify(event)}\n\n`).join(''), {
    headers: { 'Content-Type': 'text/event-stream' },
  })))
  const events: AIEvent[] = []
  await runOfficialAI('/content', { operation: 'compose' }, new AbortController().signal, event => events.push(event))
  expect(events).toEqual(payload)
})

it.each(['text/event-stream', 'application/x-ndjson'])('opts in to credit events over %s and delivers the final result before done', async contentType => {
  const payload = [
    { type: 'credit_estimate', credit: { enabled: true, points: null, status: 'estimating' } },
    { type: 'delta', text: '正文' },
    { type: 'credit_estimate', credit: { enabled: true, points: '9007199254740993', status: 'estimated' } },
    { type: 'stage', stage: 'format' },
    { type: 'credit_result', credit: { enabled: true, points: '9007199254740994', status: 'settled' } },
    { type: 'done' },
  ]
  const body = payload.map(event => contentType === 'text/event-stream' ? `data: ${JSON.stringify(event)}\n\n` : `${JSON.stringify(event)}\n`).join('')
  const fetch = vi.fn().mockResolvedValue(new Response(body, { headers: { 'Content-Type': contentType } }))
  vi.stubGlobal('fetch', fetch)
  const events: AIEvent[] = []
  await runOfficialAI('/content', { operation: 'compose' }, new AbortController().signal, event => events.push(event))
  expect(events).toEqual(payload)
  expect(fetch.mock.calls[0][1].headers.get('X-AI-Credits')).toBe('1')
})

it('parses a nonfatal image job event before done', async () => {
  const payload = [
    { type: 'image_job', stage: 'image', image_job_id: '9007199254740993', article_id: 'article-1', purpose: 'body', status: 'running', position: 2 },
    { type: 'image_job_error', stage: 'image', code: 'image_unavailable', message: '配图未发起，正文不受影响。' },
    { type: 'done' },
  ]
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(payload.map(event => `data: ${JSON.stringify(event)}\n\n`).join(''), { headers: { 'Content-Type': 'text/event-stream' } })))
  const events: AIEvent[] = []
  await runOfficialAI('/content', { operation: 'compose' }, new AbortController().signal, event => events.push(event))
  expect(events).toEqual(payload)
})

it('decodes clarification and image positions independently from the article body', async () => {
  for (const event of [
    { type: 'question', text: '你希望用户做什么？' },
    { type: 'compose', title: '下单前', digest: '一句话记账', image_hint: '', image_positions: [2, 4] },
  ]) {
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify(event) + '\n{"type":"done"}\n', {
      headers: { 'Content-Type': 'application/x-ndjson' },
    }))
    const items: AIEvent[] = []
    await runOfficialAI('/content', { operation: 'compose', guided: 'ask' }, new AbortController().signal, e => items.push(e))
    expect(items[0]).toEqual(event)
  }
})

it('accepts rich layout events and rejects unsafe nested styles', async () => {
  const run = (color: string, accent = '#247568') => {
    const changes = [
      { block: 0, style: 'callout', accent }, { block: 1, style: 'lead', border: 'left', highlights: [{ quote: '周五', underline: true, color }] },
    ]
    const events = [{ type: 'layout', changes }, { type: 'done' }]
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(events.map(event => JSON.stringify(event)).join('\n'), {
      headers: { 'Content-Type': 'application/x-ndjson' },
    })))
    return runOfficialAI('/content', { operation: 'format' }, new AbortController().signal, vi.fn())
  }
  await expect(run('#AB3020')).resolves.toBeUndefined()
  await expect(run('#AB3020', 'url(bad)')).rejects.toThrow('格式无效')
  await expect(run('red;position:fixed')).rejects.toThrow('格式无效')
})

it('rejects unsupported chat skills before dispatch', async () => {
  const payload = [{ type: 'action', skill: 'publish', instruction: '发布' }, { type: 'done' }]
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(payload.map(event => JSON.stringify(event)).join('\n'), {
    headers: { 'Content-Type': 'application/x-ndjson' },
  })))
  const onEvent = vi.fn()
  await expect(runOfficialChat('/content', { operation: 'chat', instruction: '发布', skills: ['write'], history: [] },
    new AbortController().signal, onEvent)).rejects.toThrow('格式无效')
  expect(onEvent).not.toHaveBeenCalled()
})
