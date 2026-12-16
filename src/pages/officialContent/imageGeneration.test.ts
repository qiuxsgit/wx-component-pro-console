import { afterEach, expect, it, vi } from 'vitest'
import { startImage } from './useImagePolling'
import { imageCost, pendingImageJob, reusableImageJobs } from './imageJob'

it('reports reserved and actual credits separately', () => {
  const job = { id: '17', purpose: 'body' as const, frozen_points: '16', charged_points: '13' }
  expect(imageCost({ ...job, state: 'running' })).toBe('已冻结 16 点')
  expect(imageCost({ ...job, state: 'succeeded' })).toBe('本次消耗 13 点')
  expect(imageCost({ ...job, state: 'failed', charged_points: '0' })).toBe('未扣点')
  expect(imageCost({ ...job, state: 'succeeded', billing_pending: true })).toBe('点数待核对')
})

it('keeps previous usable paid images available after a newer failure', () => {
  expect(reusableImageJobs([
    { id: '19', purpose: 'cover', state: 'failed' },
    { id: '18', purpose: 'cover', state: 'succeeded', asset_id: '71' },
    { id: '17', purpose: 'body', state: 'succeeded', asset_id: '70' },
    { id: '16', purpose: 'cover', state: 'succeeded', asset_id: '69' },
  ], 'cover', '16').map(job => job.id)).toEqual(['18'])
})

it('polls only while the job is in progress', () => {
  expect(pendingImageJob('running')).toBe(true)
  expect(pendingImageJob('failed')).toBe(false)
  expect(pendingImageJob('queued')).toBe(true)
  expect(pendingImageJob('settling')).toBe(true)
  expect(pendingImageJob('succeeded')).toBe(false)
})

afterEach(() => vi.unstubAllGlobals())

it('submits one image job with the current points and request ID in a single action', async () => {
  const input = { draft_id: '12', article_id: '35', purpose: 'cover' as const, prompt: '海边' }
  const job = { id: '13', state: 'running', purpose: 'cover', frozen_points: '13' }
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json({ code: 200, data: { points: '13' } }))
    .mockResolvedValueOnce(Response.json({ code: 200, data: job }))
  vi.stubGlobal('fetch', fetch)
  await expect(startImage('/content', '2', input, 'same-request')).resolves.toEqual(job)
  expect(fetch.mock.calls.map(([url]) => url)).toEqual(['/api/v1/content/image-jobs/quote', '/api/v1/content/image-jobs'])
  expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({ ...input, points: '13', request_id: 'same-request' })
})

it('does not create a job if no image model is available', async () => {
  const fetch = vi.fn().mockResolvedValueOnce(Response.json({ code: 400, message: '无可用模型' }))
  vi.stubGlobal('fetch', fetch)
  const input = { draft_id: '12', article_id: '35', purpose: 'body' as const, prompt: '日出' }
  await expect(startImage('/content', '2', input, 'request-id')).rejects.toThrow('无可用模型')
  expect(fetch).toHaveBeenCalledTimes(1)
})

it('聊天配图自动按报价提交一次，报价变化时不自动重试', async () => {
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json({ code: 200, data: { points: '13', exact: true } }))
    .mockResolvedValueOnce(Response.json({ code: 409, message: '报价已变化' }))
  vi.stubGlobal('fetch', fetch)
  const input = { draft_id: '12', article_id: '35', purpose: 'body' as const, prompt: '日出' }
  await expect(startImage('/content', '2', input, 'request-id')).rejects.toThrow('报价已变化')
  expect(fetch).toHaveBeenCalledTimes(2)
  expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({ ...input, request_id: 'request-id', points: '13' })
})
