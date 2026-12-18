import { Alert, Button } from 'antd'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, ApiError, errorText } from '../lib/api'
import { authorizerPath } from '../lib/model'
import { oaPagePath, readOAEntry } from '../lib/oaEntry'
import { Loading } from '../ui'

export function OAEntry({ search, onExpired }: { search: string; onExpired: () => void }) {
  const [failure, setFailure] = useState('')
  const target = readOAEntry(search)
  useEffect(() => {
    const target = readOAEntry(search)
    if (!target) return
    const controller = new AbortController()
    void api<{ enabled: boolean }>(`${authorizerPath(target.tid, target.appid)}/oa-entry`, { signal: controller.signal }).then(result => {
      if (controller.signal.aborted) return
      if (result.enabled) window.location.replace(oaPagePath(target))
      else setFailure('当前环境尚未接入公众号工作台。')
    }).catch((error: unknown) => {
      if (controller.signal.aborted) return
      if (error instanceof ApiError && error.code === 401) onExpired()
      else if (error instanceof ApiError && (error.code === 403 || error.code === 404)) setFailure('当前账号无权访问此公众号，或该公众号的微信授权已失效。')
      else setFailure(errorText(error))
    })
    return () => controller.abort()
  }, [search, onExpired])

  const message = target ? failure : '公众号工作台链接无效。请从微信账号详情重新进入。'
  if (!message) return <Loading />
  return <main className="entry-main">
    <Alert type="warning" showIcon title={message} />
    <Link to={target ? authorizerPath(target.tid, target.appid) : '/'}><Button>返回微信工作台</Button></Link>
  </main>
}
