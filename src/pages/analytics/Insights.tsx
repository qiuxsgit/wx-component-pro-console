import { Button } from 'antd'
import { FallOutlined, RightOutlined, RiseOutlined } from '@ant-design/icons'
import { useState } from 'react'
import { format, metricTitles, period, type Item, type Report, type Scope } from '../../lib/analytics'
import { useRequest } from '../../lib/useRequest'
import { Change, Dialog, Pager, Query, Result, Rows } from './Report'
import { Legend, Plot, Trend, kindName } from './Trend'

function Evidence({ scope, item, close, drill }: {
  scope: Scope; item: Item; close: () => void; drill: (item: Item) => void
}) {
  const ad = item.kind === 'ads'
  const metric = ad ? 'income' : item.labels?.metric || ''
  const source = item.labels?.source
  const account: Scope = { ...scope, appid: item.appid, kind: item.kind === 'ads' ? 'mp' : item.kind, scope: ad ? scope.scope ?? 'publisher' : undefined }
  const endpoint = (ad ? 'ads/' : '') + 'insights/' + encodeURIComponent(item.rule) + '/evidence'
  const action = ad ? '查看广告位' : source ? '查看来源分析' : '查看' + kindName(item.kind === 'oa' ? 'oa' : 'mp') + '分析'
  return <Dialog title={item.title} close={close} action={<Button type="primary" onClick={() => { close(); drill(item) }}>{action}</Button>}>
    <p>{item.description}</p>
    <Query scope={account} endpoint={endpoint} params={{ source }} empty="统计数据已更新，请刷新洞察列表。">{data => <>
      <div className="an-stamp">
        <div>本期 {period(scope)}<b>{format(metric, data.value)}</b></div>
        <div>上期 {period(scope, true)}<b>{format(metric, data.previous)}</b></div>
        <div>较上期<b><Change value={data.change} /></b></div>
      </div>
      {ad ? <Rows headers={['指标','本期','上期','变化']} items={data.items} cells={({ name, labels, values: v }) => {
        const key = labels?.metric || ''
        return [name, format(key, v?.value), format(key, v?.previous), <Change value={v?.change} />]
      }} /> : <>
        <div className="an-between"><h2>{metricTitles[metric] || '每日数据'}趋势</h2><Legend /></div>
        <Plot points={data.points} metric={metric} />
      </>}
      {data.message && <p className="an-foot">命中规则 · {data.message}</p>}
    </>}</Query>
    {ad && <Trend metric="income" scope={account} />}
  </Dialog>
}

export function Insights({ scope, request, page, setPage, drill, showAll }: {
  scope: Scope; request: ReturnType<typeof useRequest<Report>>; page: number; setPage: (n: number) => void
  drill: (item: Item) => void; showAll?: () => void
}) {
  const [selection, setSelection] = useState<{ item: Item; revision: number }>()
  const item = selection?.revision === scope.revision ? selection.item : undefined
  const title = scope.scope ? '收益洞察' : '自动洞察'
  return <section className={'an-panel an-insights' + (showAll ? '' : ' an-full')}>
    <div className="an-between"><h2>{title}</h2>{showAll && <button className="an-link" onClick={showAll}>查看全部 <RightOutlined /></button>}</div>
    <Result request={request} empty="当前范围暂无洞察">{data => <>
      {!data.items?.length && <div className="an-state">当前范围暂无洞察</div>}
      {data.items?.map((note, index) => {
        const down = (note.values?.change ?? 0) < 0
        const risk = note.labels?.metric === 'oa_cancel_user' ? !down : down
        return <button className="an-note" key={index} onClick={() => setSelection({ item: note, revision: scope.revision })}>
          <span className={'an-tile ' + (risk ? 'an-down' : 'an-up')}>{down ? <FallOutlined /> : <RiseOutlined />}</span>
          <span><strong>{note.title}</strong><small>{note.description}</small></span>
          <RightOutlined />
        </button>
      })}
      {!showAll && <Pager page={page} onChange={setPage} total={data.total} />}
    </>}</Result>
    {item && <Evidence scope={scope} item={item} close={() => setSelection(undefined)} drill={drill} />}
  </section>
}
