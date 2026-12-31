import { Alert, Button } from 'antd'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, ApiError, errorText } from '../lib/api'
import { authorizerPath, workspacePath, workspaceHome } from '../lib/model'
import { oaConfigHint, oaQuery, readOAEntry } from '../lib/oaEntry'
import { Loading } from '../ui'

function completeHandoff(origin: string, state: string, code: string, query: string) {
  if (!/^[a-f0-9]{64}$/.test(code)) throw new Error('登录凭证无效，请从微信工作台重新进入。')
  const form = document.createElement('form')
  form.method = 'post'
  form.action = `${origin}/api/oa/v1/handoff/complete`
  for (const [name, value] of Object.entries(query ? { state, code, query } : { state, code })) {
    const field = document.createElement('input')
    field.type = 'hidden'
    field.name = name
    field.value = value
    form.append(field)
  }
  document.body.append(form)
  form.submit()
  form.remove()
}

export function OAEntry({ search, onExpired }: { search: string; onExpired: () => void }) {
  const [failure, setFailure] = useState('')
  const target = readOAEntry(search)
  useEffect(() => {
    const target = readOAEntry(search)
    if (!target) return
    const controller = new AbortController()
    const path = `${target.appid ? authorizerPath(target.tid, target.appid) : workspacePath(target.tid)}/oa-entry` as const
    const { signal } = controller
    void api<{ enabled: boolean; oa_origin?: string }>(path, { signal }).then(async result => {
      if (signal.aborted) return
      const { tid, appid, page, state, challenge } = target
      const origin = result.oa_origin
      if (!result.enabled || !origin) return setFailure(oaConfigHint)
      if (!origin.startsWith('https://') || new URL(origin).origin !== origin || origin === window.location.origin) {
        return setFailure('公众号工作台地址配置错误，请联系管理员。')
      }
      // start 的 URL 只带结构化目标，业务参数留在当前标签页，交接完成时通过表单提交。
      const key = `wechat-workspace:oa-query:${tid}:${appid}:${page}`
      if (!state || !challenge) {
        if (target.query) sessionStorage.setItem(key, target.query)
        else sessionStorage.removeItem(key)
        window.location.replace(`${origin}/api/oa/v1/handoff/start?${new URLSearchParams(appid ? { tid, appid, page } : { tid, page })}`)
        return
      }
      const { code } = await api<{ code: string }>(path, {
        signal, method: 'POST', headers: { 'X-Workspace-Request': '1' }, body: { state, challenge, page },
      })
      if (signal.aborted) return
      const query = oaQuery(page, sessionStorage.getItem(key) ?? '')
      completeHandoff(origin, state, code, query)
      sessionStorage.removeItem(key)
    }).catch((error: unknown) => {
      if (controller.signal.aborted) return
      if (error instanceof ApiError && error.code === 401) onExpired()
      else if (error instanceof ApiError && (error.code === 403 || error.code === 404)) setFailure(target.appid ? '当前账号无权访问此公众号，或该公众号的微信授权已失效。' : '当前账号无权访问此工作空间。')
      else setFailure(errorText(error))
    })
    return () => controller.abort()
  }, [search, onExpired])

  const message = target ? failure : '公众号工作台链接无效。请从微信工作台重新进入。'
  if (!message) return <Loading />
  return <main className="entry-main">
    <Alert type="warning" showIcon title={message} />
    <Link to={target?.appid ? authorizerPath(target.tid, target.appid) : target ? workspaceHome(target.tid) : '/'}><Button>返回微信工作台</Button></Link>
  </main>
}
