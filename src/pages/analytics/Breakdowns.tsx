import { Button } from 'antd'
import { RightOutlined } from '@ant-design/icons'
import { useState, type ReactNode } from 'react'
import { number, percent, type Item, type Scope } from '../../lib/analytics'
import { oaEntryPath } from '../../lib/oaEntry'
import { Change, Dialog, Query, TablePanel } from './Report'
import { Trend } from './Trend'

const colors = ['#416cee', '#16bca4', '#9477eb', '#f4af48', '#78a1ed', '#93a3c5', '#db7697', '#236877']
export function AccountLink({ item, open }: { item: Item; open: () => void }) {
  return <button className="an-link an-name" aria-label={item.name} title={item.name + ' · ' + item.appid} onClick={open}>
    <span className="an-avatar" aria-hidden>{item.name?.slice(0, 1)}</span><span>{item.name || item.appid}</span>
  </button>
}

function Distribution({ scope, details }: { scope: Scope; details?: () => void }) {
  const oa = scope.kind === 'oa'
  return <section className="an-panel">
    <div className="an-between"><h2>{oa ? '公众号阅读来源' : '小程序访问来源'}</h2>
      {details && <button className="an-link" onClick={details}>查看详情 <RightOutlined /></button>}
    </div>
    <Query endpoint="sources/distribution" scope={scope} params={{ limit: 100 }}>{({ value, items }) => {
      if (!items?.length) return <div className="an-state">{value === 0 ? (oa ? '阅读人次 0' : '打开次数 0') : '暂无来源数据'}</div>
      let offset = 0
      const stops = items.map((item, i) => {
        const start = offset
        offset += item.values?.share_pct ?? 0
        return colors[i % colors.length] + ' ' + start + '% ' + offset + '%'
      })
      return <div className="an-sources">
        <div className="an-ring" style={{ background: offset ? 'conic-gradient(' + stops.join(',') + ')' : undefined }}>
          <div><b>{number(value)}</b><small>{oa ? '阅读人次' : '打开次数'}</small></div>
        </div>
        <div className="an-shares">{items.map((item, i) => <div key={i} title={item.name + ' · ' + number(item.values?.value)}>
          <i style={{ background: colors[i % colors.length] }} /><span>{item.name}</span><b>{percent(item.values?.share_pct)}</b>
        </div>)}</div>
      </div>
    }}</Query>
  </section>
}

export function Sources({ scope, segment, details, account, single }: {
  scope: Scope; segment?: ReactNode; details?: () => void; account: (item: Item) => void; single: boolean
}) {
  const [source, setSource] = useState<Item>()
  const oa = scope.kind === 'oa'
  const metric = oa ? '阅读人次' : '打开次数'
  const ranking = <TablePanel title={single ? '账号表现' : '账号对比'} extra={details && segment}
    scope={scope} endpoint="accounts" headers={['微信账号', oa ? '日均阅读人数' : '日均访问人数', '较上期', oa ? '新增关注' : '访问次数']}
    cells={item => [<AccountLink item={item} open={() => account(item)} />,
      <>{number(item.values?.[oa ? 'oa_read_daily_avg' : 'mp_visit_uv_daily_avg'])}
        {item.message && <small className="an-reason">{item.message}</small>}</>,
      <Change value={item.values?.change} />, number(item.values?.[oa ? 'oa_new_user' : 'mp_visit_pv'])]} />
  return <>
    {!details && <div className="an-between"><h2>来源分析</h2>{segment}</div>}
    <div className="an-split an-lower">
      <Distribution scope={scope} details={details} />
      {details ? ranking : <TablePanel title="渠道对比" scope={scope} endpoint="sources/comparison"
        headers={['入口', metric, '上期', '占比', '变化']} cells={item => [
          <button className="an-link" onClick={() => setSource(item)}>{item.name}</button>,
          number(item.values?.value), number(item.values?.previous), percent(item.values?.share_pct), <Change value={item.values?.change} />,
        ]} />}
    </div>
    {!details && <>
      <p className="an-foot">{oa ? '同一读者可来自多个场景，占比按各来源阅读人次合计计算。' : '按微信返回的打开次数统计，同一人多次打开会分别计数。'}</p>
      {ranking}
    </>}
    {source && <Dialog title={source.name + ' · ' + metric} close={() => setSource(undefined)}>
      <Trend metric={metric} source={source.id} scope={scope} />
      <TablePanel title="账号贡献" scope={scope} endpoint={'sources/' + encodeURIComponent(source.id) + '/accounts'}
        headers={['微信账号', metric, '上期', '变化']}
        cells={({ name, values: v }) => [name, number(v?.value), number(v?.previous), <Change value={v?.change} />]} />
    </Dialog>}
  </>
}

const dimensions: Record<string, string> = { province: '省份', city: '城市', genders: '性别', platforms: '系统', devices: '设备', ages: '年龄' }
const cohort = (item: Item) => item.labels?.cohort === 'new' ? '新增用户' : item.labels?.cohort === 'active' ? '活跃用户' : '—'

type TopicProps = { scope: Scope; accounts: Map<string, string> }
export function MiniReports({ scope, accounts }: TopicProps) {
  return <>
    <TablePanel title="停留与深度" endpoint="engagement" scope={scope}
      headers={['小程序', '人均停留（秒）', '次均停留（秒）', '访问深度']}
      cells={({ name, values: v }) => [name, number(v?.stay_time_uv, 2), number(v?.stay_time_session, 2), number(v?.visit_depth, 2)]} />
    <TablePanel title="留存" endpoint="retention" scope={scope}
      headers={['小程序', '用户群', '留存天数', '基准人数', '留存人数', '留存率']}
      cells={item => [accounts.get(item.appid), cohort(item), number(item.values?.days), number(item.values?.base), number(item.values?.count), percent(item.values?.rate)]} />
    <TablePanel title="页面表现" endpoint="pages" scope={scope}
      headers={['小程序', '页面路径', '访问次数', '访问人数', '停留（秒）', '进入', '退出', '分享次数', '分享人数']}
      cells={({ name, appid, values: v }) => [accounts.get(appid), <span title={name} className="an-ellipsis">{name}</span>, number(v?.pv), number(v?.uv), number(v?.stay, 2),
        number(v?.entry), number(v?.exit), number(v?.share), number(v?.share_uv)]} />
    <TablePanel title="用户画像" extra={<small>统计日 {scope.end}</small>} endpoint="portrait" scope={scope}
      headers={['小程序', '用户群', '维度', '分类', '人数']}
      cells={item => [accounts.get(item.appid), cohort(item), dimensions[item.labels?.dimension ?? ''] || item.labels?.dimension, item.name, number(item.values?.count)]} />
  </>
}

const finishRate = (item: Item) => item.values?.finish == null ? '—' : percent(item.values.finish * 100)

export function OfficialReports({ scope, accounts }: TopicProps) {
  const [article, setArticle] = useState<Item>()
  return <>
    <TablePanel title="关注来源" endpoint="follow-sources" scope={scope}
      headers={['来源', '新增关注']} cells={({ name, values }) => [name, number(values?.count)]} />
    <TablePanel title="内容表现" extra={<small>按发表日期筛选，每篇最多统计发表后 30 天</small>} endpoint="articles" scope={scope}
      headers={['图文', '公众号', '发表日期', '累计阅读人数', '累计分享人数', '阅读完成率', '统计截止日']}
      cells={item => [<button className="an-link an-ellipsis" title={item.name} onClick={() => setArticle(item)}>{item.name}</button>,
        accounts.get(item.appid), item.labels?.date, number(item.values?.read), number(item.values?.share), finishRate(item), item.labels?.stat_date]} />
    {article && <Dialog title={article.name} close={() => setArticle(undefined)}
      action={<Button type="primary" href={oaEntryPath({ tid: scope.tid, appid: article.appid, page: 'analytics' })} target="_blank" rel="noopener">打开公众号数据分析</Button>}>
      <p>发表于 {article.labels?.date} 统计截至 {article.labels?.stat_date}</p>
      <div className="an-stamp">
        <div>累计阅读人数<b>{number(article.values?.read)}</b></div>
        <div>累计分享人数<b>{number(article.values?.share)}</b></div>
        <div>阅读完成率<b>{finishRate(article)}</b></div>
      </div>
    </Dialog>}
  </>
}
