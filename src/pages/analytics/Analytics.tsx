import { Button, Segmented, Select, Space } from 'antd'
import { CalendarOutlined, QuestionCircleOutlined, SyncOutlined } from '@ant-design/icons'
import { useCallback, useEffect, useState } from 'react'
import { analyticsAccess, analyticsPath, period, yesterday, type Item, type Kind, type Report, type Scope } from '../../lib/analytics'
import { watchAuthorization } from '../../lib/authorization'
import type { WeChatAccount, WorkspaceDetail } from '../../lib/model'
import type { Project } from '../../lib/projects'
import { useRequest } from '../../lib/useRequest'
import { Loading, PageHeading } from '../../ui'
import { MiniReports, OfficialReports, Sources } from './Breakdowns'
import { Insights } from './Insights'
import { Dialog, pageSize } from './Report'
import { Contributions, DailyAds, Inventory, Settlements } from './Revenue'
import { Sync } from './Sync'
import { adsMetrics, Metric, metricKind, mpMetrics, oaMetrics, Trend } from './Trend'
import './analytics.css'

interface Props {
  workspace: WorkspaceDetail
  accounts: WeChatAccount[]
  projects: Project[]
  showAgencyAds?: boolean
  checking?: boolean
  review?: () => void
  scopeRevision?: number
}
const tabs = { overview: '工作空间总览', mp: '小程序', oa: '公众号', sources: '来源分析', insights: '自动洞察', ads: '自营广告收益', agency: '代运营收益' }
type Tab = keyof typeof tabs
const kindOf = (account: WeChatAccount): Kind => account.account_type === 2 ? 'mp' : 'oa'

export function Analytics(props: Props) {
  const access = analyticsAccess(props.workspace)
  if (!access.visible) return null
  return <Dashboard {...props} key={props.workspace.tenant_id + JSON.stringify(access) + String(!!props.showAgencyAds)} />
}

function Dashboard({ workspace, accounts, projects, showAgencyAds, checking, review, scopeRevision = 0 }: Props) {
  const access = analyticsAccess(workspace)
  const regular = access.mp || access.oa
  const end = yesterday()
  const [tab, setTab] = useState<Tab>(regular ? 'overview' : 'ads')
  const [project, setProject] = useState('')
  const [appid, setAppid] = useState('')
  const [days, setDays] = useState(14)
  const [selected, setSelected] = useState('')
  const [kind, setKind] = useState<Kind>('mp')
  const [revision, setRevision] = useState(0)
  const refresh = useCallback(() => setRevision(n => n + 1), [])
  useEffect(() => watchAuthorization(workspace.tenant_id, id => {
    if (!id || !appid || id === appid) refresh()
  }), [workspace.tenant_id, appid, refresh])
  const [help, setHelp] = useState(false)
  const [section, setSection] = useState('收益表现')
  const [group, setGroup] = useState<'account' | 'slot'>('account')
  const [allFrom, setAllFrom] = useState<Tab>('overview')
  const [page, setPage] = useState(1)
  const all = tab === 'insights'
  const view = all ? allFrom : tab
  const agency = view === 'agency'
  const ad = agency || view === 'ads'
  const projectIds = projects.find(p => p.id === project)?.appids
  const available = accounts.filter(a => a.auth_status === 1 && (!project || projectIds?.includes(a.appid)))
  const canShow = (type: Kind) => available.some(a => kindOf(a) === type)
  const options = available.filter(a => ad ? kindOf(a) === 'mp' : access[kindOf(a)])
  const included = options.filter(a => !appid || a.appid === appid)
  const names = new Map(included.map(a => [a.appid, a.nick_name || a.appid]))
  const mp = view !== 'oa' && included.some(a => kindOf(a) === 'mp')
  const oa = view !== 'mp' && included.some(a => kindOf(a) === 'oa')
  const both = mp && oa
  const type = both ? kind : oa ? 'oa' : 'mp'
  const scope: Scope = {
    tid: workspace.tenant_id, project_id: project, appid, days, end, keepData: true, revision: revision + scopeRevision,
    kind: both ? undefined : type, scope: agency ? 'ads' : ad ? 'publisher' : undefined,
  }
  const scopeKey = analyticsPath(scope, 'sync/status')
  const metrics = ad ? adsMetrics : both ? [mpMetrics[0], mpMetrics[1], oaMetrics[0], oaMetrics[2]] : oa ? oaMetrics : mpMetrics
  const metric = metrics.includes(selected) ? selected : metrics[0]
  const performance = tab !== 'sources' && !(ad && section !== '收益表现')
  const insights = useRequest<Report>(!checking && performance && (mp || oa) ? analyticsPath(scope, ad ? 'ads/insights' : 'insights',
    all ? { page, limit: pageSize } : { limit: 3 }) : null, scope)
  const count = performance && insights[0].status === 'success' ? insights[0].data.total : undefined

  function go(next: Tab, id = appid) {
    const account = available.find(a => a.appid === id)
    const target = next === 'ads' || next === 'agency' ? 'mp' : next
    if (account) {
      const current = kindOf(account)
      const compatible = target === 'mp' || target === 'oa' ? current === target : access[current]
      if (!compatible) id = ''
    }
    setTab(next)
    setAppid(id)
    setSection('收益表现')
    setPage(1)
    setSelected('')
    setGroup('account')
    setAllFrom('overview')
    if (next !== 'sources') setKind(next === 'oa' ? 'oa' : 'mp')
  }

  function drill(item: Item) {
    if (item.kind === 'ads') {
      go(agency ? 'agency' : 'ads', item.appid)
      setGroup('slot')
    } else {
      go(item.labels?.source ? 'sources' : item.kind, item.appid)
      setKind(item.kind)
      setSelected(item.labels?.metric || '')
    }
  }

  const segment = both && <Segmented value={type} onChange={setKind}
    options={[{ label: '小程序', value: 'mp' }, { label: '公众号', value: 'oa' }]} />
  const notes = <Insights key={scopeKey} scope={scope} request={insights} page={page} setPage={setPage} drill={drill}
    showAll={all ? undefined : () => { setPage(1); setAllFrom(tab); setTab('insights') }} />

  return <div className="analytics">
    {checking ? <Loading /> : <PageHeading title={<>数据分析 <Button type="text" aria-label="查看统计口径" icon={<QuestionCircleOutlined />} onClick={() => setHelp(true)} /></>}
      action={<Space size={8}>
        {access.projects && <Select aria-label="选择项目" style={{ width: 150 }} value={project}
          options={[{ value: '', label: '全部项目' }, ...projects.map(p => ({ value: p.id, label: p.name }))]}
          onChange={id => {
            setProject(id)
            const ids = projects.find(p => p.id === id)?.appids
            const hasMP = !id || accounts.some(a => a.auth_status === 1 && kindOf(a) === 'mp' && ids?.includes(a.appid))
            go(ad && (hasMP || !regular) ? view : 'overview', '')
          }} />}
        <Select aria-label="选择账号" style={{ width: 180 }} value={appid} showSearch={{ optionFilterProp: 'label' }}
          options={[{ value: '', label: '全部账号' }, ...options.map(a => ({ value: a.appid, label: a.nick_name ? a.nick_name + ' · ' + a.appid : a.appid }))]}
          onChange={id => {
            if (ad) { setAppid(id); setPage(1); return }
            const chosen = options.find(a => a.appid === id)
            const next = view === 'mp' || view === 'oa' ? chosen ? kindOf(chosen) : 'overview' : view
            go(next, id)
          }} />
        <Select aria-label="统计周期" prefix={<CalendarOutlined />} style={{ width: 124 }} value={days}
          options={[7,14,30].map(n => ({ value: n, label: '近 ' + n + ' 天' }))} onChange={n => { setDays(n); setPage(1) }} />
        <Button icon={<SyncOutlined />} onClick={review ?? refresh}>刷新</Button>
      </Space>} />}
    <div className={checking ? undefined : "an-tabs"}>
      {!checking && (Object.keys(tabs) as Tab[]).map(key => {
        const visible = key === 'agency' ? showAgencyAds && access.ads :
          key === 'mp' || key === 'oa' || key === 'ads' ? access[key] : regular
        if (!visible) return null
        const disabled = key === 'mp' || key === 'ads' || key === 'agency' ? !canShow('mp') : key === 'oa' ? !canShow('oa') : false
        return <button key={key} aria-pressed={tab === key || (all && ad && !regular && key === view)}
          title={disabled ? '当前范围没有此类已授权账号' : undefined} disabled={disabled} onClick={() => go(key)}>
          {tabs[key]}{key === 'insights' && !ad && !!count && <span>{count}</span>}
        </button>
      })}
      {(mp || oa) && <Sync key={scopeKey} scope={scope} checking={checking} owner={access.owner} refresh={refresh} />}
    </div>
    {checking ? null : !mp && !oa ? <div className="an-panel an-state">当前范围没有可查看的已授权账号</div> : <>
      {ad && !all && <div className="an-between">
        <Segmented value={section} options={agency ? ['收益表现', '结算记录'] : ['收益表现', '每日明细', '广告位清单', '结算记录']} onChange={setSection} />
        <button className="an-link" onClick={() => setHelp(true)}>收益口径 <QuestionCircleOutlined /></button>
      </div>}
      {all ? <>
        {view !== 'overview' && <div className="an-between">
          <button className="an-link" onClick={() => setTab(view)}>← 返回{ad ? '收益表现' : tabs[view]}</button>
          {regular && <button className="an-link" onClick={() => go('insights')}>查看所有洞察</button>}
        </div>}
        {notes}
      </> : ad && section === '结算记录' ? <Settlements scope={scope} /> :
        ad && section === '每日明细' ? <DailyAds scope={scope} /> :
        ad && section === '广告位清单' ? <Inventory scope={scope} /> : <>
        {performance && <>
          <div className="an-cards">{metrics.map(m => <Metric key={m} metric={m} selected={m === metric} scope={scope}
            choose={() => { setSelected(m); setKind(metricKind(m)) }} />)}</div>
          <div className="an-split"><Trend scope={scope} metric={metric} />{notes}</div>
        </>}
        {ad ? <Contributions scope={scope} efficiency={access.mp} group={group} setGroup={setGroup}
          drill={item => drill({ ...item, kind: 'ads' })} /> :
          <Sources scope={{ ...scope, kind: type }} segment={segment} details={tab === 'sources' ? undefined : () => go('sources')}
            single={included.filter(a => kindOf(a) === type).length === 1} account={item => go(type, item.appid)} />}
        {tab === 'mp' && <MiniReports accounts={names} scope={scope} />}
        {tab === 'oa' && <OfficialReports accounts={names} scope={scope} />}
      </>}
    </>}
    {!checking && help && <Dialog title={ad ? '广告收益口径' : '统计口径与洞察规则'} close={() => setHelp(false)}>
      <p>按北京时间统计至 {end}。本期 {period(scope)} 与此前等长的 {period(scope, true)} 对比。</p>
      {ad ? <>
        <p>{agency ? '代运营收入按广告发生日汇总，展示小程序一方的分账份额。' : '自营广告收入按微信流量主接口返回的日期和广告位汇总。没有记录的日期在趋势图中留空。'}结算按微信账期展示，不能与日报相加。</p>
        <p>千次曝光收益按曝光量加权。点击率为总点击量除以总曝光量。贡献占比以当前范围内同一来源的广告收入为分母。</p>
      </> : <>
        <p>访问、来源和公众号统计中，微信成功查询后无记录的日期按 0 统计。尚未查询或拉取失败的日期不补零。</p>
        <p>日均人数按各账号每天的人数之和除以天数，跨账号未去重。次数和关注增减按期累计。</p>
        {access.mp && <p>小程序按打开次数区分入口，同一人多次打开会分别计数。</p>}
        {access.oa && <p>公众号来源按期累计阅读人次，同一人可能出现在多个场景。</p>}
      </>}
      <p>仅比较两期数据完整的账号。上期为零时不计算变化幅度。缺失或延迟的数据不参与洞察，指标同时变化不能说明因果关系。</p>
    </Dialog>}
  </div>
}
