import { useEffect, useEffectEvent } from 'react'
import { api, errorText, type ApiPath } from '../../lib/api'
import { notifyWorkspaceCredits } from '../../lib/workspaceCredits'
import { pendingImageJob, type ImageJob, type ImagePurpose, type ImageQuote } from './imageJob'

type ImageInput = { draft_id: string; article_id: string; purpose: ImagePurpose; prompt: string }

export async function startImage(path: ApiPath, workspaceID: string, body: ImageInput, requestID: string) {
  const quote = await api<ImageQuote>(`${path}/image-jobs/quote`, { method: 'POST', body })
  const job = await api<ImageJob>(`${path}/image-jobs`, {
    method: 'POST', body: { ...body, request_id: requestID, points: quote.points },
  })
  notifyWorkspaceCredits(workspaceID, pendingImageJob(job.state) ? 'started' : 'finished')
  return job
}

export function useImagePolling(path: ApiPath, workspaceID: string, job: ImageJob | undefined,
  onUpdate: (job: ImageJob) => void, onError: (error: string) => void) {
  const jobID = pendingImageJob(job?.state) ? job?.id : undefined
  const update = useEffectEvent(onUpdate)
  const fail = useEffectEvent(onError)
  useEffect(() => {
    if (!jobID) return
    const controller = new AbortController()
    let timer: number
    const poll = async () => {
      try {
        const next = await api<ImageJob>(`${path}/image-jobs/${encodeURIComponent(jobID)}`, { signal: controller.signal })
        if (controller.signal.aborted) return
        update(next)
        if (!pendingImageJob(next.state)) {
          notifyWorkspaceCredits(workspaceID, 'finished')
          return
        }
      } catch (cause) {
        if (controller.signal.aborted) return
        fail(errorText(cause))
      }
      timer = window.setTimeout(poll, document.hidden ? 10000 : 2000)
    }
    timer = window.setTimeout(poll, document.hidden ? 10000 : 1000)
    return () => { controller.abort(); window.clearTimeout(timer) }
  }, [jobID, path, workspaceID])
}
