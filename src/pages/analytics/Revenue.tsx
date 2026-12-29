import { Button, Segmented } from 'antd'
import { useState } from 'react'
import { money, number, percent, period, type Item, type Scope, type Value } from '../../lib/analytics'
import { AccountLink } from './Breakdowns'
import { Change, Dialog, Query, TablePanel } from './Report'

function incomeLabel(scope: Scope) {
  return scope.scope === 'publisher' ? '广告收入' : '分账收入'
}

export function DailyAds({ scope }: { scope: Scope }) {
  return <TablePanel title="每日广告明细" scope={scope} endpoint="ads/daily"
    headers={['日期', '小程序', '广告收入', '拉取量', '曝光量', '曝光率', '点击量', '点击率', '千次收益']}
    cells={({ name, labels, values: v }) => [labels?.date, name, money(v?.income), number(v?.requests),
      number(v?.exposure), percent(v?.exposure_rate), number(v?.clicks), percent(v?.ctr), money(v?.ecpm)]} />
}

export function Inventory({ scope }: { scope: Scope }) {
  return <TablePanel title="广告位清单" extra={<small>微信最近一次同步的广告位，不受统计周期影响</small>}
    scope={scope} endpoint="ads/inventory" empty="当前范围暂无广告位"
    headers={['小程序', '广告单元', '广告位 ID', '类型', '状态', '尺寸（像素）', '视频时长（秒）']}
    cells={({ name, appid, id, labels, values }) => {
      const status = labels?.status
      const min = values?.duration_min, max = values?.duration_max
      return [labels?.account || appid, name || '—', <code>{id}</code>,
        <span title={labels?.type}>{labels?.slot_name || labels?.slot || '—'}</span>,
        status === 'AD_UNIT_STATUS_ON' ? '已开启' : status === 'AD_UNIT_STATUS_OFF' ? '已关闭' : status || '—',
        labels?.size || '—', min != null && max != null ? min + ' – ' + max : max != null ? '最长 ' + max : min != null ? '最短 ' + min : '—']
    }} />
}

function RevenueDetail({ scope, item, efficiency }: { scope: Scope; item: Item; efficiency: boolean }) {
  const account = { ...scope, appid: item.appid }
  return <>
    <Query scope={account} endpoint={'ads/accounts/' + encodeURIComponent(item.appid)}>{data => {
      const v = data.items?.[0]?.values
      return <>
        <div className="an-stamp">
          <div>{incomeLabel(scope)}<b>{money(v?.income)}</b></div>
          <div>曝光量<b>{number(v?.exposure)}</b></div>
          <div>点击量<b>{number(v?.clicks)}</b></div>
        </div>
        <div className="an-stamp">
          <div>广告拉取量<b>{number(v?.requests)}</b></div>
          <div>曝光率<b>{percent(v?.exposure_rate)}</b></div>
          <div>点击率<b>{percent(v?.ctr)}</b></div>
          <div>千次曝光收益<b>{money(v?.ecpm)}</b></div>
        </div>
      </>
    }}</Query>
    {efficiency && <>
      <h2>访问效率</h2>
      <Query scope={account} endpoint="ads/efficiency">{data => {
        const v = data.items?.[0]?.values
        return <>
          <div className="an-stamp">
            <div>每活跃用户日收入<b>{money(v?.arpu, 4)}</b></div>
            <div>每活跃用户日曝光<b>{number(v?.per_user_exposure, 2)}</b></div>
            <div>每千次访问收入<b>{money(v?.per_thousand_visits)}</b></div>
          </div>
          <p className="an-foot">活跃用户日按每日访问人数累加，同一人多天访问会分别计入。仅统计访问和广告数据均可用的日期。</p>
        </>
      }}</Query>
    </>}
  </>
}

function SlotDetail({ scope, slot }: { scope: Scope; slot: string }) {
  return <>
    <TablePanel scope={scope} title="小程序贡献" endpoint="ads/contributions" params={{ group: 'account', slot }}
      headers={['小程序', incomeLabel(scope), '曝光量', '点击量', '点击率']}
      cells={({ name, values: v }) => [name, money(v?.income), number(v?.exposure), number(v?.clicks), percent(v?.ctr)]} />
    <TablePanel scope={scope} title="广告单元" endpoint="ads/units" params={{ slot }}
      headers={['广告单元', '小程序', incomeLabel(scope), '拉取量', '曝光量', '曝光率', '点击量', '点击率']}
      cells={({ name, appid, labels, values: v }) => [name, labels?.account || appid, money(v?.income), number(v?.requests),
        number(v?.exposure), percent(v?.exposure_rate), number(v?.clicks), percent(v?.ctr)]} />
    <small>同一笔收入分别按小程序和广告单元展示，两表不可相加。</small>
  </>
}

type Group = 'account' | 'slot'
export function Contributions({ scope, group, setGroup, efficiency, drill }: {
  scope: Scope; group: Group; setGroup: (g: Group) => void; efficiency: boolean; drill: (item: Item) => void
}) {
  const [detail, setDetail] = useState<Item>()
  const slots = group === 'slot'
  return <>
    <TablePanel title="收益贡献" scope={scope} endpoint="ads/contributions" params={{ group }}
      extra={<Segmented value={group} onChange={setGroup} options={[{ label: '按小程序', value: 'account' }, { label: '按广告位类型', value: 'slot' }]} />}
      headers={[slots ? '广告位类型' : '小程序', incomeLabel(scope), '较上期', '收入占比', '曝光量', '千次收益', '点击率']}
      cells={item => {
        const v = item.values
        return [
          slots ? <button className="an-link" onClick={() => setDetail(item)}>{item.name}</button> : <AccountLink item={item} open={() => setDetail(item)} />,
          item.message || <b>{money(v?.income)}</b>, <Change value={v?.change} />,
          <>{v?.share_pct != null && <span className="an-bar"><i style={{ width: v.share_pct + '%' }} /></span>}{percent(v?.share_pct)}</>,
          number(v?.exposure), money(v?.ecpm), percent(v?.ctr),
        ]
      }} />
    {detail && <Dialog title={detail.name + ' · 收益明细'} close={() => setDetail(undefined)}
      action={!slots && <Button type="primary" onClick={() => { setDetail(undefined); drill(detail) }}>按广告位查看</Button>}>
      <p>{period(scope)} · {slots ? '按广告位类型合计' : '按账号合计'}</p>
      {slots ? <SlotDetail scope={scope} slot={detail.id} /> : <RevenueDetail scope={scope} item={detail} efficiency={efficiency} />}
    </Dialog>}
  </>
}

const totals = [['revenue','累计收入'], ['penalty','累计扣除'], ['settled','累计已结算']]
const amount = (v: Value) => v == null ? '待核实' : money(v)
export function Settlements({ scope }: { scope: Scope }) {
  const [bill, setBill] = useState<Item>()
  return <>
    <div className="an-between"><h2>账号累计金额</h2><small>微信累计值 · 不随上方日期变化</small></div>
    <div className="an-cards">{totals.map(([metric, title]) => <section className="an-panel an-card" key={metric}>
      <small>{title}</small>
      <Query endpoint={'ads/settlement-totals/' + metric} scope={scope}>{data => <strong>{amount(data.value)}</strong>}</Query>
    </section>)}</div>
    <TablePanel title="微信结算记录" extra={<small>仅展示与 {period(scope)} 有重叠的完整账期</small>} scope={scope}
      endpoint="ads/settlements" empty="所选日期暂无结算记录"
      headers={['小程序', '收入账期', '结算金额', '状态', '更新日期', '操作']}
      cells={item => [item.name, item.labels?.zone, amount(item.values?.amount),
        <span className={item.labels?.status === '已付款' ? 'an-up' : undefined}>{item.labels?.status}</span>, item.labels?.date,
        <button className="an-link" onClick={() => setBill(item)}>查看明细</button>]} />
    <p className="an-foot">微信按半月出账，结算金额不按天拆分。已结算与已付款分开标示。金额单位待核实时暂不展示数值。</p>
    {bill && <Dialog title={bill.name + ' · 结算明细'} close={() => setBill(undefined)}>
      <p>{bill.labels?.zone} · {bill.labels?.status}</p>
      <div className="an-stamp"><div>本账期结算金额<b>{amount(bill.values?.amount)}</b></div><div>更新日期<b>{bill.labels?.date}</b></div></div>
      <TablePanel title="按广告位类型" scope={{ ...scope, appid: bill.appid }} endpoint={'ads/settlements/' + encodeURIComponent(bill.id)}
        headers={['广告位类型', '结算金额']} cells={item => [item.name, amount(item.values?.amount)]} />
    </Dialog>}
  </>
}
