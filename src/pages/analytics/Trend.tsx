import { useId, useState } from 'react'
import { analyticsPath, format, metricTitles, period, type Kind, type Point, type Report, type Scope, type Value } from '../../lib/analytics'
import { useRequest } from '../../lib/useRequest'
import { Change, Query, Result } from './Report'

export const mpMetrics = ['mp_visit_uv_daily_avg', 'mp_visit_pv', 'mp_visit_uv_new', 'mp_session_cnt']
export const oaMetrics = ['oa_read_daily_avg', 'oa_share_daily_avg', 'oa_new_user', 'oa_cancel_user']
export const adsMetrics = ['income', 'exposure', 'ecpm', 'ctr']
export const metricKind = (metric: string): Kind => metric.startsWith('oa_') ? 'oa' : 'mp'
export const kindName = (kind: Kind) => kind === 'oa' ? '公众号' : '小程序'

// Split the line at missing dates. An isolated valid point still has a round cap.
function segments(values: Value[], min: number, max: number) {
  const lines: string[] = []
  values.forEach((value, i) => {
    if (value == null) return
    const x = i * 100 / Math.max(1, values.length - 1)
    const y = max === min ? 50 : 100 * (max - value) / (max - min)
    if (values[i - 1] == null) lines.push(`M${x},${y}h0`)
    else lines[lines.length - 1] += `L${x},${y}`
  })
  return lines
}

function Spark({ points }: { points: Point[] }) {
  const values = points.map(p => p.value)
  const available = values.filter(v => v != null)
  if (!available.length) return null
  return <svg className="an-spark" aria-hidden viewBox="0 0 100 100" preserveAspectRatio="none">
    <path d={segments(values, Math.min(...available), Math.max(...available)).join(' ')} vectorEffect="non-scaling-stroke" />
  </svg>
}

export function Metric({ metric, selected, scope, choose }: { metric: string; selected: boolean; scope: Scope; choose: () => void }) {
  const ad = !!scope.scope
  const name = scope.scope === 'publisher' && metric === 'income' ? '自营广告收入' : metricTitles[metric]
  const label = (ad ? '' : kindName(metricKind(metric))) + name
  const request = useRequest<Report>(analyticsPath(scope, (ad ? 'ads/' : '') + 'metrics/' + metric, { kind: metricKind(metric) }), scope)
  return <div className="an-panel an-card" data-active={selected}>
    <button aria-pressed={selected} aria-label={name} onClick={choose}>{label}</button>
    <Result request={request} compact>{data => <>
      <strong>{format(metric, data.value)}</strong>
      <div className="an-delta" title={'上期 ' + format(metric, data.previous)}>
        较上期 <Change value={data.previous === 0 ? null : data.change} />
        {data.points && <Spark points={data.points} />}
      </div>
    </>}</Result>
  </div>
}

export function Plot({ points = [], metric }: { points?: Point[]; metric: string }) {
  const [index, setIndex] = useState<number>()
  const id = useId()
  const values = points.flatMap(p => [p.value, p.previous]).filter(v => v != null)
  if (!values.length) return <div className="an-state">暂无趋势数据</div>
  const peak = Math.max(...values, 0.01)
  const step = 10 ** Math.floor(Math.log10(peak / 4))
  const max = Math.ceil(peak / (4 * step)) * 4 * step
  const active = index == null ? undefined : points[index]
  const position = (i: number) => i * 100 / Math.max(1, points.length - 1) + '%'
  const lines = segments(points.map(p => p.value), 0, max)
  const previous = segments(points.map(p => p.previous), 0, max)
  const ticks = new Set(Array.from({ length: 6 }, (_, i) => Math.round((points.length - 1) * i / 5)))
  return <div className="an-plot" tabIndex={0} role="group" aria-label="每日趋势，左右方向键查看数据"
    onMouseMove={e => {
      const bounds = e.currentTarget.getBoundingClientRect()
      setIndex(Math.round((e.clientX - bounds.left) / bounds.width * (points.length - 1)))
    }}
    onMouseLeave={() => setIndex(undefined)} onFocus={() => setIndex(0)} onBlur={() => setIndex(undefined)}
    onKeyDown={e => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
      e.preventDefault()
      setIndex(Math.max(0, Math.min(points.length - 1, (index ?? 0) + (e.key === 'ArrowLeft' ? -1 : 1))))
    }}>
    {[0,1,2,3,4].map(i => <div key={i} className="an-gridline" style={{ top: i * 25 + '%' }}>
      <span>{(max - i * max / 4).toLocaleString('zh-CN', { notation: 'compact', maximumFractionDigits: 3 })}</span>
    </div>)}
    <svg aria-hidden viewBox="0 0 100 100" preserveAspectRatio="none">
      <defs><linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
        <stop offset="0%" stopColor="var(--focus)" stopOpacity=".14" />
        <stop offset="100%" stopColor="var(--focus)" stopOpacity=".01" />
      </linearGradient></defs>
      {lines.length === 1 && points[0].value != null && points.at(-1)?.value != null &&
        <path d={lines[0] + ' L100,100 L0,100 Z'} fill={'url(#' + id + ')'} />}
      <path className="an-previous" d={previous.join(' ')} vectorEffect="non-scaling-stroke" />
      <path className="an-current" d={lines.join(' ')} vectorEffect="non-scaling-stroke" />
    </svg>
    {[...ticks].map(i => <span className="an-tick" key={i} style={{ left: position(i) }}>{points[i].date.slice(5).replace('-', '/')}</span>)}
    {active && index != null && <div className="an-marker" style={{ left: position(index) }}>
      {active.value != null && <i style={{ top: (1 - active.value / max) * 100 + '%' }} />}
      <div className="an-tooltip" role="status" style={index > (points.length - 1) / 2 ? { right: 8 } : { left: 8 }}>
        <p>本期 {active.date} <b>{format(metric, active.value)}</b></p>
        <p>上期 {active.previous_date} {format(metric, active.previous)}</p>
      </div>
    </div>}
  </div>
}

export function Legend() {
  return <div className="an-legend"><span>本期</span><span>上期</span></div>
}

export function Trend({ scope, metric, source }: { scope: Scope; metric: string; source?: string }) {
  const ad = !!scope.scope
  const endpoint = source ? 'sources/' + encodeURIComponent(source) + '/trend' : ad ? 'ads/trend' : 'trend'
  const title = source ? metric : scope.scope === 'publisher' && metric === 'income' ? '自营广告收入' :
    (ad ? '' : kindName(metricKind(metric))) + metricTitles[metric].replace('日均', '')
  const unit = metric === 'income' || metric === 'ecpm' ? '（元）' : metric === 'ctr' ? '（%）' : ''
  return <section className="an-panel an-trend">
    <div className="an-between"><h2>{title}趋势{unit}</h2><Legend /></div>
    <Query scope={scope} endpoint={endpoint} params={source ? {} : { metric, kind: metricKind(metric) }}>{data =>
      <Plot points={data.points} metric={metric} />}</Query>
    <div className="an-between an-foot"><span>{period(scope)} 对比 {period(scope, true)}</span>
      <span>{ad ? '按广告发生日' : !scope.appid && !source ? '跨账号人数未去重' : ''}</span>
    </div>
  </section>
}
