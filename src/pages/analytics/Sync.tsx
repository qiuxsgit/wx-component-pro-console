import { Button } from 'antd'
import { InfoCircleOutlined } from '@ant-design/icons'
import { useEffect, useRef, useState } from 'react'
import { api, errorText } from '../../lib/api'
import { analyticsPath, type Report, type Scope } from '../../lib/analytics'
import { useRequest } from '../../lib/useRequest'
import { Dialog, states, TablePanel } from './Report'
import { kindName } from './Trend'

export function Sync({ scope, owner, refresh }: { scope: Scope; owner: boolean; refresh: () => void }) {
  const [open, setOpen] = useState(false)
  const [sending, setSending] = useState(false)
  const [failure, setFailure] = useState('')
  const [status, retry] = useRequest<Report>(analyticsPath(scope, 'sync/status'), scope)
  const pending = useRef(false)
  const data = status.status === 'success' ? status.data : undefined

  useEffect(() => {
    if (!data) return
    if (data.running) {
      pending.current = true
      const timer = window.setTimeout(retry, 3000)
      return () => window.clearTimeout(timer)
    }
    if (pending.current) {
      pending.current = false
      refresh()
    }
  }, [data, retry, refresh])

  async function sync() {
    setSending(true)
    setFailure('')
    try {
      await api(analyticsPath(scope, 'sync'), { method: 'POST', body: {} })
      pending.current = true
      retry()
    } catch (error) { setFailure(errorText(error)) } finally { setSending(false) }
  }

  const failed = status.status === 'error' || data?.state === 'error'
  const restricted = !!data?.blocked && data.blocked === data.total
  const state = data?.running ? '同步中' : restricted ? '暂无可同步账号' : data ? states[data.state] : '正在读取…'
  const label = data?.state === 'ok' && !data.running ? '数据截至 ' + (data.end || scope.end).slice(5).replace('-', '/') : state
  const count = !data || restricted || data.covered == null || data.total == null ? '' :
    ' · 完整 ' + data.covered + '/' + data.total + ' 个账号'
  return <>
    {failed ? <button className="an-link an-sync an-down" onClick={retry}>同步状态读取失败，重试</button> :
      <button className="an-sync" onClick={() => setOpen(true)} aria-label="同步状态">{label}{count} <InfoCircleOutlined /></button>}
    {open && <Dialog title="同步状态" close={() => setOpen(false)}
      action={owner && <Button type="primary" loading={sending} disabled={!data || data.running} onClick={sync}>重新同步</Button>}>
      <p>统计截至 {scope.end} {state}{count}</p>
      {data?.updated_at && <p>最近成功同步于 {data.updated_at}</p>}
      {scope.scope === 'ads' && restricted && <p>服务商代查收益需要单独授权签约。小程序自营流量主的开通状态不受影响。</p>}
      <TablePanel scope={scope} endpoint="sync/accounts" title="账号同步结果" headers={['微信账号', '账号类型', '状态']}
        cells={item => [item.name, item.kind === 'ads' ? '小程序' : kindName(item.kind), item.message || states[item.state ?? '']]} />
      {failure && <p role="alert" className="an-down">{failure}</p>}
      {failed && <Button type="link" onClick={retry}>重试同步状态</Button>}
    </Dialog>}
  </>
}
