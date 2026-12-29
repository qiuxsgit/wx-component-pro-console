import { useCallback, useEffect, useState } from 'react'
import { api, type ApiPath } from './api'

type Result<T> = { status: 'loading' } | { status: 'success'; data: T; refreshing?: boolean } | { status: 'error'; error: unknown }

export function useRequest<T>(path: ApiPath | null, { keepData = false, revision = 0 } = {}): [Result<T>, () => void] {
  const [version, setVersion] = useState(0)
  const [loaded, setLoaded] = useState<{ path: ApiPath; version: number; revision: number; result: Result<T> }>()
  const retry = useCallback(() => setVersion(previous => previous + 1), [])

  useEffect(() => {
    if (path === null) return
    const controller = new AbortController()
    const finish = (result: Result<T>) => {
      if (!controller.signal.aborted) setLoaded({ path, version, revision, result })
    }
    void api<T>(path, { signal: controller.signal }).then(
      data => finish({ status: 'success', data }),
      error => finish({ status: 'error', error }),
    )
    return () => controller.abort()
  }, [path, version, revision])

  if (loaded?.path === path) {
    if (loaded.version === version && loaded.revision === revision) return [loaded.result, retry]
    if (keepData && loaded.result.status === 'success') return [{ ...loaded.result, refreshing: true }, retry]
  }
  return [{ status: 'loading' }, retry]
}
