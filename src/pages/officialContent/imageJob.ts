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

export function imageCost(job: ImageJob) {
  if (job.billing_pending) return '点数待核对'
  if (pendingImageJob(job.state)) return job.frozen_points ? '已冻结 ' + formatCredits(job.frozen_points) + ' 点' : ''
  if (job.charged_points == null) return ''
  return job.charged_points === '0' ? '未扣点' : '本次消耗 ' + formatCredits(job.charged_points) + ' 点'
}

export function pendingImageJob(state?: ImageJob['state']) {
  return state === 'queued' || state === 'running' || state === 'settling'
}

export function reusableImageJobs(jobs: ImageJob[], purpose: ImagePurpose, displayedID?: string) {
  return jobs.filter((job): job is ImageJob & { asset_id: string } =>
    job.purpose === purpose && job.state === 'succeeded' && !!job.asset_id && job.id !== displayedID)
}
