import { formatCredits } from '../../lib/workspaceCredits'

export type ImagePurpose = 'cover' | 'body'

export interface ImageQuote {
  model_name: string
  meter: 'image_count' | 'image_token'
  points: string
  exact: boolean
}

export interface ImageJob {
  id: string
  purpose: ImagePurpose
  state: 'queued' | 'running' | 'settling' | 'succeeded' | 'failed'
  asset_id?: string
  frozen_points?: string
  charged_points?: string
  billing_pending?: boolean
  error?: string
}

export function imageQuoteLabel(quote: ImageQuote) {
  if (quote.points === '0') return '免扣点'
  return `${quote.exact ? '' : '最多冻结 '}${formatCredits(quote.points)} 点`
}

export function needsNewImageQuote(before: ImageQuote, after: ImageQuote, oldPrompt: string, newPrompt: string) {
  return oldPrompt !== newPrompt || before.model_name !== after.model_name || before.meter !== after.meter ||
    before.points !== after.points || before.exact !== after.exact
}

export function pendingImageJob(state?: ImageJob['state']) {
  return state === 'queued' || state === 'running' || state === 'settling'
}

export function reusableImageJobs(jobs: ImageJob[], purpose: ImagePurpose, displayedID?: string) {
  return jobs.filter((job): job is ImageJob & { asset_id: string } =>
    job.purpose === purpose && job.state === 'succeeded' && !!job.asset_id && job.id !== displayedID)
}
