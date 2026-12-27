import { useEffect, useRef, useState } from 'react'
import { useBeforeUnload, useBlocker } from 'react-router-dom'
import { api, ApiError, errorText, type ApiPath } from '../lib/api'
import type { Draft, Overview, Refs } from '../lib/mpFiling'
import { upload } from './MPMaterials'

type Update = { step?: number; reuse?: Refs; remove?: string[] }

export function useFilingDraft(path: ApiPath, initial: Draft) {
  const [draft, setDraft] = useState(initial)
  const latest = useRef(initial)
  const [error, setError] = useState('')
  const [stale, setStale] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failedUpdate, setFailedUpdate] = useState<Update>()
  const [status, setStatus] = useState('草稿已保存')
  const timer = useRef<number>(undefined)
  const dirty = useRef(false)
  const saving = useRef<Promise<void> | undefined>(undefined)
  const controller = useRef(new AbortController())
  useEffect(() => {
    const c = new AbortController()
    controller.current = c
    return () => { clearTimeout(timer.current); c.abort() }
  }, [])
  const unsaved = () => dirty.current || busy || !!failedUpdate || stale
  useBeforeUnload(e => { if (unsaved()) e.preventDefault() })
  const blocker = useBlocker(unsaved)
  useEffect(() => {
    if (blocker.state === 'blocked') clearTimeout(timer.current)
  }, [blocker.state])
  function stay() {
    blocker.reset?.()
    if (dirty.current && !busy && !error) change(latest.current)
  }

  function replace(next: Draft) {
    latest.current = next
    setDraft(next)
  }
  async function report(cause: unknown) {
    setStatus('未保存')
    const message = errorText(cause)
    setError(message)
    if (!(cause instanceof ApiError) || ![403, 404, 409].includes(cause.code)) return
    clearTimeout(timer.current)
    setStale(true)
    if (cause.code !== 409) return
    try {
      const current = (await api<Overview>(path, { signal: controller.current.signal })).current
      if (current?.updated_by) setError(message + '。最近操作人 · ' + current.updated_by)
    } catch { /* 保留原冲突提示 */ }
  }
  // 只有一个请求在途。等待期间输入合并到 latest，响应只推进版本，不覆盖后续编辑。
  async function save(update: Update = {}) {
    const source = latest.current
    const { id, revision, kind, step, form } = source
    setStatus('保存中…')
    const saved = await api<Draft>(`${path}/draft`, {
      method: 'POST', body: { id, revision, kind, step, form, ...update }, signal: controller.current.signal,
    })
    dirty.current = source !== latest.current
    if (dirty.current) {
      replace({ ...latest.current, revision: saved.revision, updated_by: saved.updated_by, updated_at: saved.updated_at })
    } else {
      // 输入中的敏感值只留在本页，切步或复用时以服务器清理和脱敏后的快照为准。
      replace(Object.keys(update).length ? saved : { ...saved, form })
    }
    setError('')
    setStatus(dirty.current ? '待保存' : '已自动保存')
  }
  async function flush() {
    while (saving.current) await saving.current
    if (!dirty.current || controller.current.signal.aborted) return
    const pending = save()
    saving.current = pending
    try { await pending } finally { saving.current = undefined }
  }
  function change(next: Draft) {
    if (busy || stale) return
    replace(next)
    setStatus('待保存')
    dirty.current = true
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => void flush().catch(report), 550)
  }
  async function run(operation: (current: Draft) => Promise<void>, intent?: Update) {
    if (busy || stale) return
    clearTimeout(timer.current)
    setBusy(true)
    try {
      await flush()
      if (!controller.current.signal.aborted) await operation(latest.current)
    } catch (cause) {
      setFailedUpdate(intent)
      await report(cause)
    } finally { setBusy(false) }
  }
  function update(options: Update) { return run(() => save(options), options) }
  function retry(done?: () => void) {
    return run(async () => {
      if (failedUpdate) await save(failedUpdate)
      setFailedUpdate(undefined)
      done?.()
    }, failedUpdate)
  }
  function cancelUpdate() {
    setFailedUpdate(undefined)
    setError('')
    if (dirty.current) change(latest.current)
    else setStatus('草稿已保存')
  }
  async function attach(slot: string, file: File) {
    let failure: unknown
    await run(async current => {
      const result = await upload(path, slot, file, current, controller.current.signal).catch(cause => {
        if (cause instanceof ApiError && [403, 404, 409].includes(cause.code)) throw cause
        failure = cause
      })
      if (!result) return
      if (!result.bound || !result.revision) throw new ApiError('请重新加载草稿，核对材料关联状态。', 409)
      replace({ ...current, revision: result.revision, refs: { ...current.refs, [slot]: result.id || 'bound' } })
      setStatus('材料已入库')
      setError('')
    })
    if (failure) throw failure
  }
  return { draft, busy, status, stale, error, change, run, update, attach, failedUpdate, retry, cancelUpdate, blocker, stay }
}
