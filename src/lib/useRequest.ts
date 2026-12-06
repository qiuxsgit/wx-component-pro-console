import { useCallback, useEffect, useState } from 'react'
import { api, type ApiPath } from './api'

type Result<T> = { status: 'loading' } | { status: 'success'; data: T } | { status: 'error'; error: unknown }

export function useRequest<T>(path: ApiPath | null, { keepData = false } = {}): [Result<T>, () => void] {
  const [version, setVersion] = useState(0)
  const [loaded, setLoaded] = useState<{ path: ApiPath; version: number; result: Result<T> }>()
  const retry = useCallback(() => setVersion(previous => previous + 1), [])

  useEffect(() => {
    if (path === null) return
    const controller = new AbortController()
    const finish = (result: Result<T>) => {
      if (!controller.signal.aborted) setLoaded({ path, version, result })
    }
    void api<T>(path, { signal: controller.signal }).then(
      data => finish({ status: 'success', data }),
      error => finish({ status: 'error', error }),
    )
    return () => controller.abort()
  }, [path, version])

  const current = loaded?.path === path && (loaded.version === version || (keepData && loaded.result.status === 'success'))
  return [current ? loaded.result : { status: 'loading' }, retry]
}
