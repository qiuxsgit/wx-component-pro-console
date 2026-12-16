import { Button, Empty, Modal, Skeleton } from 'antd'
import { useEffect, useId, useRef, useState } from 'react'
import { useRequest } from './lib/useRequest'
import { creditBalancePath, creditLedgerPath, formatCreditChange, formatCredits, watchWorkspaceCredits,
  type CreditBalance, type CreditCursor, type CreditEntry, type CreditFilter, type CreditLedger } from './lib/workspaceCredits'
import { RequestError } from './ui'
import './workspaceCredits.css'

const filters = [
  { value: '', label: '全部' },
  { value: 'gain', label: '获取' },
  { value: 'spend', label: '消耗' },
] as const

const operations: Record<string, string> = {
  chat: '公众号 AI 对话', write: '写公众号文案', continue: '公众号续写', format: '公众号排版', review: '公众号审稿', draft: '生成公众号草稿',
  compose: '公众号 AI 成稿', generate_cover: '生成封面', generate_image: '生成配图',
}

const entryTime = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
})

function LedgerTable({ items }: { items: CreditEntry[] }) {
  return <div className="credit-table-wrap">
    <table className="credit-ledger" aria-label="点数流水">
      <thead><tr><th scope="col">时间</th><th scope="col">事项</th><th scope="col">点数变动</th><th scope="col">变动后可用</th></tr></thead>
      <tbody>{items.map(item => {
        const detail = item.kind === 'run' ? item.change === '0' ? '本次未扣点' : '按实际用量结算' : ''
        const title = item.kind === 'adjust' ? item.change.startsWith('-') ? '平台调减' : '平台发放' : operations[item.operation] ?? 'AI 编辑'
        const gain = item.kind === 'adjust' && !item.change.startsWith('-')
        const time = new Date(item.recorded_at * 1000)
        return <tr key={item.id}>
          <td><time dateTime={time.toISOString()}>{entryTime.format(time)}</time></td>
          <td><div className="credit-ledger-title">{title}{detail && <small>{detail}</small>}</div></td>
          <td className={gain ? 'credit-gain' : item.change === '0' ? 'credit-muted' : undefined}>{formatCreditChange(item.change)} 点</td>
          <td>{formatCredits(item.available_after)} 点</td>
        </tr>
      })}</tbody>
    </table>
  </div>
}

export function WorkspaceCredits({ workspaceId, name }: { workspaceId: string; name: string }) {
  const rulesId = useId()
  const [open, setOpen] = useState(false)
  const [showRules, setShowRules] = useState(false)
  const [filter, setFilter] = useState<CreditFilter>('')
  const [cursors, setCursors] = useState<CreditCursor[]>([])
  const [balance, refreshBalance] = useRequest<CreditBalance>(creditBalancePath(workspaceId), { keepData: true })
  const [ledger, refreshLedger] = useRequest<CreditLedger>(open ? creditLedgerPath(workspaceId, filter, cursors.at(-1)) : null, { keepData: true })
  const data = balance.status === 'success' ? balance.data : undefined
  const settlementDelay = useRef(0)

  useEffect(() => {
    if (data) settlementDelay.current = data.settlement_retry_after_ms
  }, [data])

  useEffect(() => {
    const refresh = () => { refreshBalance(); refreshLedger() }
    let quickRetry: number | undefined
    let settlementRetry: number | undefined
    const stop = watchWorkspaceCredits(workspaceId, activity => {
      refresh()
      if (activity === 'aborted') {
        window.clearTimeout(quickRetry)
        window.clearTimeout(settlementRetry)
        quickRetry = window.setTimeout(refresh, 1000)
        if (settlementDelay.current) settlementRetry = window.setTimeout(refresh, settlementDelay.current + 250)
      }
    })
    window.addEventListener('focus', refresh)
    return () => {
      stop()
      window.removeEventListener('focus', refresh)
      window.clearTimeout(quickRetry)
      window.clearTimeout(settlementRetry)
    }
  }, [workspaceId, refreshBalance, refreshLedger])

  function openLedger() {
    setFilter('')
    setCursors([])
    setShowRules(false)
    refreshBalance()
    refreshLedger()
    setOpen(true)
  }

  const page = ledger.status === 'success' ? ledger.data : undefined
  const next = page?.next

  return <>
    <Button className="workspace-credit-trigger" aria-haspopup="dialog" onClick={openLedger}>
      <span className="workspace-credit-chip" aria-hidden="true" />
      <span>AI 点数</span><strong>{data ? formatCredits(data.available) : '—'}</strong>{data && <span className="workspace-credit-unit">点</span>}
    </Button>
    <Modal centered width={788} title={<div>AI 点数<p className="credit-dialog-context">{name} · 成员共用</p></div>}
      open={open} onCancel={() => setOpen(false)} footer={<Button onClick={() => setOpen(false)}>关闭</Button>}>
      <div className="credit-dialog-body">
        {balance.status === 'error' ? <RequestError error={balance.error} retry={refreshBalance} /> : data ?
          <dl className="credit-summary" aria-label="点数余额">
            <div><dt>可用点数</dt><dd><strong>{formatCredits(data.available)}</strong> 点</dd></div>
            <div><dt>暂时冻结</dt><dd><strong>{formatCredits(data.frozen)}</strong> 点</dd></div>
            <div><dt>累计消耗</dt><dd><strong>{formatCredits(data.charged)}</strong> 点</dd></div>
          </dl> : <Skeleton active title={false} paragraph={{ rows: 2 }} />}
        <div className="credit-ledger-heading">
          <h2>点数流水</h2>
          <Button type="link" size="small" aria-expanded={showRules} aria-controls={rulesId} onClick={() => setShowRules(value => !value)}>
            获取与扣点规则
          </Button>
        </div>
        <div className="credit-rules" id={rulesId} hidden={!showRules}>
          <p><strong>如何获取</strong>点数由平台发放。需要补充时，可联系平台工作人员。</p>
          <p><strong>如何扣点</strong>对话和文本技能分别按实际用量扣点。手动选择技能只计算技能用量。</p>
        </div>
        <div className="credit-filters" role="group" aria-label="筛选点数流水">
          {filters.map(option => <button key={option.value} type="button" aria-pressed={filter === option.value} onClick={() => {
            if (filter !== option.value) { setFilter(option.value); setCursors([]) }
          }}>{option.label}</button>)}
        </div>
        {ledger.status === 'error' ? <RequestError error={ledger.error} retry={refreshLedger} /> : page ?
          page.items.length ? <LedgerTable items={page.items} /> : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无点数记录" /> :
          <Skeleton active title={false} paragraph={{ rows: 4 }} />}
        {page && <div className="credit-ledger-footer">
          <span>共 {page.total.toLocaleString('zh-CN')} 条记录</span>
          {(!!cursors.length || !!next) && <>
            <Button size="small" disabled={!cursors.length} onClick={() => setCursors(items => items.slice(0, -1))}>上一页</Button>
            <Button size="small" disabled={!next} onClick={() => {
              if (next) setCursors(items => [...items, next])
            }}>下一页</Button>
          </>}
        </div>}
      </div>
    </Modal>
  </>
}
