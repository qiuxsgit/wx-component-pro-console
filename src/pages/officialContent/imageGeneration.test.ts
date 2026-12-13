import { expect, it } from 'vitest'
import { imageQuoteLabel, needsNewImageQuote, pendingImageJob, reusableImageJobs } from './imageJob'

const quote = { model_name: 'Image model', meter: 'image_count' as const, points: '30', exact: true }

it('distinguishes a fixed image price from a maximum Token hold', () => {
  expect(imageQuoteLabel(quote)).toBe('30 点')
  expect(imageQuoteLabel({ ...quote, points: '36', meter: 'image_token', exact: false })).toBe('最多冻结 36 点')
  expect(imageQuoteLabel({ ...quote, points: '0' })).toBe('免扣点')
})

it('keeps previous usable paid images available after a newer failure', () => {
  expect(reusableImageJobs([
    { id: '19', purpose: 'cover', state: 'failed' },
    { id: '18', purpose: 'cover', state: 'succeeded', asset_id: '71' },
    { id: '17', purpose: 'body', state: 'succeeded', asset_id: '70' },
    { id: '16', purpose: 'cover', state: 'succeeded', asset_id: '69' },
  ], 'cover', '16').map(job => job.id)).toEqual(['18'])
})

it('needs price confirmation again when prompt, price, or model changes', () => {
  expect(needsNewImageQuote(quote, quote, '配图', '配图')).toBe(false)
  expect(needsNewImageQuote(quote, { ...quote, points: '31' }, '配图', '配图')).toBe(true)
  expect(needsNewImageQuote(quote, quote, '配图', '宣传图')).toBe(true)
  expect(needsNewImageQuote(quote, { ...quote, model_name: 'Other' }, '配图', '配图')).toBe(true)
  expect(pendingImageJob('queued')).toBe(true)
  expect(pendingImageJob('settling')).toBe(true)
  expect(pendingImageJob('succeeded')).toBe(false)
})
