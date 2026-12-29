import { Button, Progress } from 'antd'
import { InfoCircleOutlined } from '@ant-design/icons'
import { useEffect, useRef, useState } from 'react'
import { analyticsEvents, errorText } from '../../lib/api'
import { analyticsPath, type Report, type Scope } from '../../lib/analytics'
import { useRequest } from '../../lib/useRequest'
import { Dialog, states, TablePanel } from './Report'
import { kindName } from './Trend'

interface SyncEvent {
  type: 'started' | 'account' | 'progress' | 'issue' | 'account_done' | 'waiting' | 'done'
  total: number
  completed: number
  name?: string
  appid?: string
  kind?: string
  begin?: string
  end?: string
  step?: number
  steps?: number
  state?: string
  message?: string
}

const kinds: Record<string, string> = {
  mp: '访问趋势', sources: '访问来源', pages: '页面表现', retention: '留存', portrait: '用户画像', oa: '公众号统计',
  publisher_ads: '自营广告日报', publisher_units: '自营广告单元', publisher_inventory: '广告位清单',
  publisher_settlements: '自营结算', ads: '代运营日报', units: '代运营广告单元', settlements: '代运营结算',
}

function activity(e: SyncEvent) {
  const range = e.begin === e.end ? e.begin : [e.begin, e.end].join(' 至 ')
  if (e.type === 'done') return e.message || (e.state === 'partial' ? '本轮已结束，部分统计待补齐' : '本轮已结束')
  if (!e.name) return '正在同步统计数据…'
  return [e.name, e.kind && kinds[e.kind], e.begin && range,
    e.steps && e.steps > 1 ? e.step + '/' + e.steps : '', e.message].filter(Boolean).join(' · ')
}

async function consume(path: ReturnType<typeof analyticsPath>, method: 'POST' | 'GET', signal: AbortSignal, update: (e: SyncEvent) => void) {
  let finished = false
  await analyticsEvents(path, method, signal, value => {
    const event = value as SyncEvent
    if (signal.aborted || finished) return
    if (event.type === 'done') finished = true
    update(event)
  })
  if (!finished) throw new Error('incomplete stream')
}

export function Sync({ scope, owner, refresh, checking }: { scope: Scope; checking?: boolean; owner: boolean; refresh: () => void }) {
  const [open, setOpen] = useState(false)
  const [sending, setSending] = useState(false)
  const [failure, setFailure] = useState('')
  const [progress, setProgress] = useState<SyncEvent>()
  const [results, setResults] = useState<Record<string, string>>({})
  const active = useRef<AbortController | null>(null)
  const path = analyticsPath(scope, 'sync/status')
  const [status, retry] = useRequest<Report>(checking ? null : path, scope)
  const data = status.status === 'success' ? status.data : undefined
  const watching = data?.running && !sending && !failure && status.status === 'success' && !status.refreshing

  useEffect(() => () => active.current?.abort(), [])
  useEffect(() => {
    if (!watching) return
    const controller = new AbortController()
    const { signal } = controller
    void consume(path, 'GET', signal, setProgress).then(() => {
      if (!signal.aborted) refresh()
    }).catch(() => {
      if (!signal.aborted) setFailure('同步进度连接中断，请重新读取状态。')
    })
    return () => controller.abort()
  }, [watching, path, refresh])

  async function sync() {
    if (active.current || data?.running) return
    const controller = new AbortController()
    active.current = controller
    setSending(true)
    setFailure('')
    setProgress(undefined)
    setResults({})
    try {
      await consume(analyticsPath(scope, 'sync'), 'POST', controller.signal, event => {
        setProgress(event)
        if (event.type === 'account_done' && event.appid) {
          const id = event.appid
          setResults(old => ({ ...old, [id]: event.message || '已处理' }))
        }
      })
      if (!controller.signal.aborted) refresh()
    } catch (error) {
      if (controller.signal.aborted) return
      setProgress(undefined)
      setFailure(error instanceof Error && error.message === 'incomplete stream'
        ? '进度连接中断，后台任务可能仍在运行。' : errorText(error))
      retry()
    } finally {
      active.current = null
      if (!controller.signal.aborted) setSending(false)
    }
  }

  // 复核权限时隐藏数据，保留原同步连接；权限或范围变化时由外层 key 卸载。
  if (checking) return null
  const failed = status.status === 'error' || data?.state === 'error'
  const running = sending || (!!data?.running && !failure)
  const total = progress?.total ?? 0
  const completed = progress?.completed ?? 0
  const restricted = !!data?.blocked && data.blocked === data.total
  const queried = !!data?.total && data.queried === data.total && data.covered !== data.total
  const state = running ? '同步中' : restricted ? '暂无可同步账号' : queried ? '已查询，有空记录' : data ? states[data.state] : '正在读取…'
  const label = running ? (total ? '同步中 ' + completed + '/' + total : '同步中') :
    data?.state === 'ok' ? '数据截至 ' + (data.end || scope.end).slice(5).replace('-', '/') : state
  const count = running || restricted || !data || data.covered == null || !data.total ? '' :
    ' · 数据齐全 ' + data.covered + '/' + data.total + ' 个账号'
  return <>
    {failed && !sending ? <button className="an-link an-sync an-down" onClick={retry}>同步状态读取失败，重试</button> :
      <button className="an-sync" onClick={() => setOpen(true)} aria-label="同步状态">{label}{count} <InfoCircleOutlined /></button>}
    {open && <Dialog title="同步状态" close={() => setOpen(false)}
      action={owner && <Button type="primary" loading={sending} disabled={!data || sending || data.running || status.status === 'success' && status.refreshing} onClick={sync}>重新同步</Button>}>
      <div className="an-sync-summary" role="status">
        <div className="an-between">
          <span>{total > 0 && (running || progress?.type === 'done') ? '已处理 ' + completed + '/' + total + ' 个账号' : '统计截至 ' + scope.end}</span>
          <small>{running ? '逐个同步，关闭弹窗后继续' : state + count}</small>
        </div>
        {running && <Progress percent={total ? Math.floor(100 * completed / total) : 0} size="small" showInfo={false} />}
        <div className="an-sync-activity" title={progress && activity(progress)}>
          {progress && (running || progress.type === 'done') ? activity(progress) : data?.updated_at ? '最近成功同步于 ' + data.updated_at : '仅统计可用账号'}
        </div>
      </div>
      {failure && <p role="alert" className="an-down">{failure} <Button type="link" size="small" onClick={() => { setFailure(''); retry() }}>重新读取状态</Button></p>}
      <TablePanel scope={scope} endpoint="sync/accounts" title="账号同步结果" headers={['微信账号', '账号类型', '状态']}
        cells={item => [item.name, item.kind === 'ads' ? '小程序' : kindName(item.kind),
          sending ? (results[item.appid] || (progress?.appid === item.appid ? '正在同步' : '等待同步')) : item.message || states[item.state ?? '']]} />
      {failed && <Button type="link" onClick={retry}>重试同步状态</Button>}
    </Dialog>}
  </>
}
