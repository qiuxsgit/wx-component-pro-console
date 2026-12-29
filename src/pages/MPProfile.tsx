import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from 'react'
import { Avatar, Button, Space, Typography } from 'antd'
import { notifyAuthorized } from '../lib/authorization'
import { wechatType } from '../lib/model'
import type { AccountProfile } from './Accounts'
import type { ApiPath } from '../lib/api'
import { useRequest } from '../lib/useRequest'
import { Loading, PanelHeading, RequestError } from '../ui'
import { MPProfileEdit, type Edit } from './MPProfileEdit'

type Quota = { modify_used_count?: number; modify_quota?: number }
export interface Profile {
  nickname: string
  principal_name: string
  principal_type?: number
  realname_status?: number
  wx_verify_info?: {
    qualification_verify?: boolean; naming_verify?: boolean; annual_review?: boolean
    annual_review_begin_time?: number; annual_review_end_time?: number
  }
  nickname_info?: Quota
  signature_info?: Quota & { signature: string }
  head_image_info?: Quota & { head_image_url: string }
  can_check_name?: boolean
  audit?: { nickname: string; audit_stat: 1 | 2 | 3; fail_reason?: string }
  audit_error?: string
}

function remaining(quota?: Quota) {
  if (quota?.modify_quota !== undefined && quota.modify_used_count !== undefined)
    return Math.max(0, quota.modify_quota - quota.modify_used_count)
}

function Field({ label, children, quota, action }: { label: string; children: ReactNode; quota?: Quota; action?: ReactNode }) {
  const count = remaining(quota)
  return <div className="settings-row"><span>{label}</span><div>{children}</div>
    <Space size={16}>
      {count !== undefined && <Typography.Text type="secondary">{label === '简介' ? '本月' : '今年'}剩余 {count} 次</Typography.Text>}
      {action}
    </Space>
  </div>
}

function Identity({ info, account }: { info: Profile; account: AccountProfile }) {
  if (account.account_type === 1) {
    const status: Record<number, string> = {
      [-1]: '未认证', 0: '微信认证', 1: '新浪微博认证', 2: '腾讯微博认证',
      3: '已资质认证，名称未认证', 4: '已资质认证，名称未认证（新浪微博认证）', 5: '已资质认证，名称未认证（腾讯微博认证）',
    }
    return <section className="panel"><PanelHeading title="账号与认证" />
      <dl className="account-detail-fields">
        <div><dt>微信号</dt><dd>{account.alias || '—'}</dd></div>
        <div><dt>原始 ID</dt><dd>{account.user_name || '—'}</dd></div>
        <div><dt>主体名称</dt><dd>{info.principal_name || account.principal_name || '—'}</dd></div>
        <div><dt>认证状态</dt><dd>{status[account.verify_type ?? -2] ?? '—'}</dd></div>
      </dl>
    </section>
  }
  const verify = info.wx_verify_info
  const date = (seconds: number) => new Date(seconds * 1000).toLocaleDateString('zh-CN')
  const verified = (value?: boolean) => value === undefined ? '—' : value ? '已认证' : '未认证'
  return <section className="panel"><PanelHeading title="主体与认证" />
    <dl className="account-detail-fields">
      <div><dt>主体名称</dt><dd>{info.principal_name || '—'}</dd></div>
      <div><dt>主体类型</dt><dd>{['个人', '企业', '媒体', '政府', '其他组织'][info.principal_type ?? -1] ?? '—'}</dd></div>
      <div><dt>实名认证</dt><dd>{['—', '成功', '处理中', '失败'][info.realname_status ?? 0] ?? '—'}</dd></div>
      <div><dt>资质认证</dt><dd>{verified(verify?.qualification_verify)}</dd></div>
      <div><dt>名称认证</dt><dd>{verified(verify?.naming_verify)}</dd></div>
      <div><dt>年审</dt><dd>{verify?.annual_review === undefined ? '—' : verify.annual_review ? '需年审' : '无需年审'}
        {!!verify?.annual_review_begin_time && !!verify.annual_review_end_time &&
          `（${date(verify.annual_review_begin_time)} 至 ${date(verify.annual_review_end_time)}）`}</dd></div>
    </dl>
  </section>
}

export function MPProfile({ path, tid, account, canManage }: {
  path: ApiPath; tid: string; account: AccountProfile; canManage: boolean
}) {
  const official = account.account_type === 1
  const base: ApiPath = official ? `${path}/oa/basic-info` : `${path}/basic-info`
  const [profile, refresh] = useRequest<Profile>(base)
  const [search, refreshSearch] = useRequest<{ searchable: boolean }>(official ? null : `${base}/search`)
  const [edit, setEdit] = useState<Edit>()
  const [notice, setNotice] = useState('')
  const info = profile.status === 'success' ? profile.data : undefined
  const signature = info?.signature_info?.signature || ''
  const avatar = info?.head_image_info?.head_image_url
  const audit = info?.audit
  const unknownType = ![0, 1, 2, 3, 4].includes(info?.principal_type ?? -1)
  const changed = useRef(false)

  const syncAccount = useEffectEvent((data: Profile) => {
    if (changed.current || (data.nickname && data.nickname !== account.nick_name) || (avatar && avatar !== account.head_img)) {
      changed.current = false
      notifyAuthorized(tid, account.appid)
    }
  })
  useEffect(() => { if (info) syncAccount(info) }, [info])

  function action(field: '名称' | '头像' | '简介', value: string | undefined, quota?: Quota) {
    if (!canManage || !info) return
    const blocked = field === '名称' && (unknownType || !!info.audit_error || audit?.audit_stat === 1)
    return <Button disabled={blocked || remaining(quota) === 0} onClick={() => setEdit({ field, info })}>
      {value ? '修改' : '设置'}{field}
    </Button>
  }

  return <>
    <section className="panel">
      <PanelHeading title={`${wechatType(account)}资料`} action={<Space size={16}>
        <span role="status" className="account-action-feedback">{notice}{notice && profile.status === 'error' && '，请刷新核对微信资料。'}</span>
        <Button disabled={profile.status === 'loading' || (!official && search.status === 'loading')}
          onClick={() => { setNotice(''); refresh(); if (!official) refreshSearch() }}>刷新</Button>
      </Space>} />
      {profile.status === 'loading' && <Loading />}
      {profile.status === 'error' && <RequestError error={profile.error} retry={refresh} />}
      {info && <>
        <Field label="头像" quota={info.head_image_info} action={action('头像', avatar, info.head_image_info)}>
          {avatar ? <Avatar size={48} src={avatar} alt={`${wechatType(account)}头像`} /> : '未设置'}
        </Field>
        {official ? <Field label="名称">{info.nickname || account.nick_name || '未设置'}</Field> :
          <Field label="名称" quota={info.nickname_info} action={action('名称', info.nickname, info.nickname_info)}>
            {info.nickname || '未设置'}
            {audit && <div className={audit.audit_stat === 2 ? 'account-action-error' : 'subtle'}>
              {audit.nickname} · {['', '审核中，暂不可修改', '审核未通过', '审核通过'][audit.audit_stat]} {audit.fail_reason}</div>}
            {info.audit_error && <div className="account-action-error">名称审核状态未知（{info.audit_error}），请刷新后再修改。</div>}
            {unknownType && <div className="subtle">无法确定主体类型，暂时无法选择改名材料。</div>}
          </Field>}
        <Field label="简介" quota={info.signature_info} action={action('简介', signature, info.signature_info)}>
          {signature || '未设置'}
        </Field>
      </>}
      {!official && search.status === 'loading' && <Loading />}
      {!official && search.status === 'error' && <RequestError error={search.error} retry={refreshSearch} />}
      {!official && search.status === 'success' && <Field label="微信搜索" action={canManage &&
        <Button onClick={() => setEdit({ field: '搜索', searchable: !search.data.searchable })}>
          {search.data.searchable ? '关闭微信搜索' : '开启微信搜索'}</Button>}>
        {search.data.searchable ? '已开启' : '已关闭'}
      </Field>}
    </section>
    {info && <Identity info={info} account={account} />}
    {canManage && edit && <MPProfileEdit path={base} account={account} edit={edit} close={() => setEdit(undefined)}
      saved={message => {
        setEdit(undefined)
        setNotice(message)
        if (edit.field === '搜索') refreshSearch()
        else { changed.current = true; refresh() }
      }} />}
  </>
}
