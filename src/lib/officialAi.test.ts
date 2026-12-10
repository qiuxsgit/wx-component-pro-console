import { afterEach, expect, it, vi } from 'vitest'
import { runOfficialAI, type AIEvent } from './officialAi'

afterEach(() => vi.unstubAllGlobals())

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
