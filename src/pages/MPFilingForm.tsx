import { useRef, useState } from 'react'
import { Alert, Button, Checkbox, Modal, Select, Space, Steps, Tag, Typography } from 'antd'
import { ArrowLeftOutlined, ArrowRightOutlined, FolderOpenOutlined, PlusOutlined } from '@ant-design/icons'
import { api, ApiError, errorText, type ApiPath } from '../lib/api'
import { clearLegalPersonRefs, combinedCustomerType, hintStep, invoices, kinds, label, materialQuery, missingStep, profiles, requiresAuthorization, stamp, states, type Category, type Dictionaries, type Draft, type Overview, type Progress } from '../lib/mpFiling'
import { appFields, authFields, identityOptions, profileFields, type Field } from '../lib/mpFilingFields'
import { useRequest } from '../lib/useRequest'
import { Loading, RequestError } from '../ui'
import { Fields, firstError, useDictionaries } from './MPFilingFields'
import { FileSlot, MaterialList } from './MPMaterials'
import { useFilingDraft } from './useFilingDraft'

type Props = { path: ApiPath; tid: string; appid: string; overview: Overview; initial: Draft; exit: (message?: string) => void }
const actionTitles: Record<string, string> = { verify: '发起管理员核验', submit: '确认提交', refill: '确认补件并重提' }

const materialHints: Record<string, string> = {
  account_supplemental: '名称检测命中关键词时，需提供名称使用依据，如商标注册证或授权书。',
  license: '上传与主体名称一致的有效证照，如营业执照。请确保证照完整、文字清晰。',
  subject_front: '上传主体负责人的证件正面，姓名和证件号码应与所填信息一致。',
  subject_back: '上传同一位主体负责人的证件反面，确保证件边角完整、文字清晰。',
  applet_front: '上传小程序负责人的证件正面，姓名和证件号码应与所填信息一致。',
  applet_back: '上传同一位小程序负责人的证件反面，确保证件边角完整、文字清晰。',
  subject_authorization: '主体负责人不是法定代表人时，需上传单位授权其办理备案的授权书。',
  applet_authorization: '小程序负责人不是法定代表人时，需上传单位授权其办理备案的授权书。',
  approval: '上传与所选审批类型和所填审批号相符的批复文件或许可证。',
  residence_permit: '备案地要求提供居住证明时，上传备案主体本人的有效居住证。',
  holding_photo: '上传小程序负责人手持本人证件的清晰照片。如备案地或审核意见另有指定，请按指定要求提供。',
  commitment_letter: '按备案地要求填写承诺书，上传签署后的完整文件。',
  business_name_change_letter: '企业更名且需说明名称变化时，上传列明原名称和现名称的更名函。',
  party_building_confirmation_letter: '备案地要求提供党建确认函时，上传按当地要求填写的确认函。',
  promise_video: '按备案地或审核意见指定的内容录制承诺视频。',
  authenticity_responsibility_letter: '按备案地要求填写真实性责任书，上传签署后的完整文件。',
  authenticity_commitment_letter: '按备案地要求填写真实性承诺书，上传签署后的完整文件。',
  website_construction_proposal: '按备案地要求上传说明建设目的和服务内容的网站建设方案书。',
  subject_other_materials: '按审核意见上传与备案主体有关的补充文件。',
  applets_other_materials: '按审核意见上传与小程序服务内容有关的补充文件。',
}

function Review({ path, appid, draft, submit, busy, go, subjects }: {
  subjects?: Dictionaries['subjects']; path: ApiPath; appid: string; draft: Draft; submit: (action: string) => void; busy: boolean; go: (step: number) => void
}) {
  const [result, retry] = useRequest<Overview>(path)
  if (result.status === 'loading') return <Loading />
  if (result.status === 'error') return <RequestError error={result.error} retry={retry} />
  const { current, wechat, blocked } = result.data
  if (current?.id !== draft.id || current.revision !== draft.revision || !current.draft)
    return <Alert type="warning" title="申请状态或版本已变化，请返回办理首页核对最新进度。" />
  const subject = subjects?.find(o => o.type === current.draft?.form.icp_subject.base_info.type)
  if (draft.kind === 'combined' && (!subject || combinedCustomerType(subject.name) !== current.draft.form.auth_data.customer_type))
    return <Alert type="warning" title="认证主体类型与单位性质不符" description="请核对主体资料，点击下一步即可同步认证类型。"
      action={<Button onClick={() => go(1)}>核对主体</Button>} />
  const missing = missingStep(draft, wechat, subjects)
  if (missing) return <Alert type="warning" title={'需要补充' + ['', '主体资料', '联系人或负责人信息和证件', '办理材料'][missing]}
    description="部分资料尚未提供或已从资料库删除，请重新填写或上传。" action={<Button onClick={() => go(missing)}>补充资料</Button>} />
  const action = current.actions?.find(a => a in actionTitles)
  const { kind, refs, form: { auth_data: auth, icp_subject: sub, icp_applets: app } } = draft
  const attachments = Object.keys(refs).filter(k => !profiles[k]).map(label)
  return <div className="filing-section"><h2>请核对申请信息</h2>
    <dl className="account-detail-fields">
      <div><dt>办理事项</dt><dd>{kinds[kind]} · {states[draft.state]}</dd></div>
      <div><dt>小程序</dt><dd>{wechat.nickname} <Typography.Text copyable>{appid}</Typography.Text></dd></div>
      <div><dt>主体</dt><dd>{wechat.subject || sub.base_info.name || '暂未获取'} {sub.organize_info.certificate_number}</dd></div>
      {kind !== 'icp' && <>
        <div><dt>申请名称</dt><dd>{auth.account_name}</dd></div>
        <div><dt>认证联系人</dt><dd>{auth.contact_info.name} {auth.contact_info.email} {auth.contact_info.mobile}</dd></div>
        <div><dt>认证费用</dt><dd>{current.paid ? '已支付，无需再次支付' : '商家在微信内自行支付'} · {invoices[auth.invoice_info?.invoice_type || 1]}</dd></div>
      </>}
      {(kind === 'combined' || kind === 'icp') && <>
        <div><dt>主体负责人</dt><dd>{sub.principal_info.name} {sub.principal_info.mobile}</dd></div>
        <div><dt>小程序负责人</dt><dd>{app.principal_info.name} {app.principal_info.mobile}</dd></div>
        <div><dt>经营和服务内容</dt><dd>{app.base_info.comment}</dd></div>
      </>}
      <div><dt>已关联材料</dt><dd>{attachments.join('、') || '未关联证明材料'}</dd></div>
    </dl>
    <Alert type={action ? 'info' : 'warning'} title={blocked[kind] || (action === 'verify' ? '微信会通知小程序管理员核验身份。核验通过后，请再次核对并确认提交。'
      : action ? '确认后将把申请信息与材料提交至微信。请留意微信通知。' : '请返回办理首页查看核验或办理进度。')} />
    {action && <div className="filing-submit"><Button type="primary" loading={busy} onClick={() => submit(action)}>{actionTitles[action]}</Button></div>}
  </div>
}

export function MPFilingForm({ path, appid, tid, overview, initial, exit }: Props) {
  const { draft, busy, status, stale, error, change, run, update, attach, failedUpdate, retry, cancelUpdate, blocker, stay } = useFilingDraft(path, initial)
  const locked = busy || stale || !!failedUpdate
  const [validate, setValidate] = useState(false)
  const [picker, setPicker] = useState('')
  const [reload, setReload] = useState(false)
  const [extra, setExtra] = useState(false)
  const area = useRef<HTMLDivElement>(null)
  const pickerTrigger = useRef<HTMLElement | null>(null)
  const { kind, step } = draft
  const { wechat: wx, current, view } = overview
  const auth = kind !== 'icp'
  const filing = kind === 'combined' || kind === 'icp'
  const keys: (keyof Dictionaries)[] = []
  if (filing && (kind === 'combined' || step < 4 || wx.principal_type === undefined)) keys.push('subjects')
  if (filing && step <= 2) keys.push('certificates')
  if (filing && step === 1) keys.push('districts')
  if (filing && step === 3) keys.push('services', 'approvals')
  if (auth && step === 3 && wx.principal_type === 0) keys.push('identities')
  const { data: dict, feedback } = useDictionaries(path, keys)
  const next = structuredClone(draft)
  const { refs, form: f } = next
  const { icp_subject: sub, icp_applets: app, auth_data: authData } = f
  const subjectName = dict.subjects?.find(o => o.type === sub.base_info.type)?.name
  const personal = wx.principal_type === 0 || subjectName === '个人'
  const titles = ['主体资料', filing ? '负责人信息' : '认证联系人', filing ? auth ? '认证与备案信息' : '备案信息' : '认证信息', '核对提交']
  const rename = kind === 'auth' && !!wx.verified && draft.state !== 'refill'
  const approvals = app.base_info.nrlx_details ?? []
  const approvalTypes = dict.approvals ?? []
  const noApproval = approvalTypes.find(o => o.name === '以上都不涉及')?.type
  const proof = (slot: string) => Object.keys(refs).some(k => k === slot || k.startsWith(slot + ':'))
  const required = new Set<string>()
  if (step === 1 && !personal) required.add('license')
  if (step === 2 && filing) {
    for (const prefix of ['subject', 'applet'] as const) {
      required.add(prefix + '_front')
      required.add(prefix + '_back')
      if (!personal && requiresAuthorization(f, prefix)) required.add(prefix + '_authorization')
    }
  }
  if (step === 3 && auth && authData.auth_identification) required.add('auth_ident_material')
  if (step === 3 && filing) approvals.forEach((a, i) => { if (a.type !== noApproval) required.add('approval:' + i) })

  function go(target: number, check = false) {
    if (check && (feedback || area.current?.querySelector('[data-invalid=true]'))) {
      setValidate(true)
      requestAnimationFrame(() => firstError(area.current))
      return
    }
    // 旧草稿可能保留另一种认证类型。只修正认证字段，不触发主体变更和材料解绑。
    const customerType = combinedCustomerType(subjectName)
    if (kind === 'combined' && step === 1 && customerType && customerType !== authData.customer_type) {
      const corrected = structuredClone(draft)
      corrected.form.auth_data.customer_type = customerType
      change(corrected)
    }
    setValidate(false)
    void update({ step: target })
  }
  function pick(slot: string) {
    pickerTrigger.current = document.activeElement as HTMLElement
    setPicker(slot)
  }
  function closePicker() {
    setPicker('')
    pickerTrigger.current?.focus()
  }
  function fields(list: Field[], slot?: string) {
    return <Fields fields={list} validate={validate} changed={() => {
        if (slot === 'legal_person') clearLegalPersonRefs(refs)
        else if (slot) delete refs[slot]
        change(next)
      }} />
  }
  function profile(slot: string) {
    return <div className="filing-profile">
      <div className="filing-bar"><h2>{profiles[slot]} {refs[slot] && <Tag color="success">已入库</Tag>}</h2>
        {view && <Button type="link" icon={<FolderOpenOutlined />} onClick={() => pick(slot)}>从资料库选择</Button>}</div>
      {fields(profileFields(slot, f, refs, dict, wx, kind), slot)}
    </div>
  }
  function materialHint(purpose: string) {
    if (purpose === 'qualification_other') {
      if (draft.state === 'refill') return '请按审核意见补充主体资质，未要求补充此项时可跳过。'
      if (personal && !filing) return '微信未要求补充资质时，可直接点击「下一步」。无需在此上传身份证。'
      return '如微信要求补充主体资质，请上传对应的证明文件。没有额外要求可跳过此项。'
    }
    if (purpose === 'auth_ident_material') {
      const identity = authData.auth_identification
      if (!identity) return '选择「个人认证身份」后需提供对应证明。未选择时可跳过。'
      const option = identityOptions(dict.identities ?? []).find(o => o.value === identity)
      return option?.requirement || `请上传能证明「${identity}」身份的材料。`
    }
    return materialHints[purpose]
  }
  function file(slot: string, invalid = required.has(slot) && !refs[slot], first = true) {
    const purpose = slot.split(':')[0]
    const status = required.has(slot) || required.has(purpose) ? '必传'
      : purpose === 'qualification_other' && draft.state !== 'refill' ? '选填' : '按需提供'
    return <div key={slot} data-invalid={invalid}>
      <FileSlot slot={slot} bound={!!refs[slot]} invalid={validate && invalid} combined={kind === 'combined'}
        guidance={first ? { status, hint: materialHint(purpose) } : undefined}
        onUpload={file => attach(slot, file)} onPick={view ? () => pick(slot) : undefined}
        onRemove={() => void update({ remove: [slot] })} />
    </div>
  }
  function multiple(purpose: string) {
    const slots = Object.keys(refs).filter(k => k.startsWith(purpose + ':')).sort((a, b) => Number(a.split(':')[1]) - Number(b.split(':')[1]))
    let index = 0
    while (refs[purpose + ':' + index]) index++
    if (index < 10 || purpose === 'account_supplemental') slots.push(purpose + ':' + index)
    return slots.map((slot, i) => file(slot, required.has(purpose) && !proof(purpose), i === 0))
  }
  function approval(index: number) {
    const item = approvals[index]
    const options = approvalTypes.filter(o => !approvals.some((a, i) => i !== index && o.type === a.type) &&
      (approvals.length <= 1 || o.type !== noApproval))
    const missing = !item || !options.some(o => o.type === item.type)
    const slot = 'approval:' + index
    const needsFile = !missing && item.type !== noApproval
    return <div key={index} className="filing-approval">
      <div className="filing-bar" data-invalid={missing}>
        <Select aria-label={'前置审批类型 ' + (index + 1)} style={{ width: '100%' }} placeholder="请选择前置审批项或以上都不涉及"
          value={item?.type} status={validate && missing ? 'error' : undefined} disabled={!!refs[slot]}
          options={options.map(o => ({ label: o.name + (o.remark ? ' · ' + o.remark : ''), value: o.type }))}
          onChange={type => { approvals[index] = { type }; app.base_info.nrlx_details = approvals; change(next) }} />
        {index > 0 && index === approvals.length - 1 && <Button disabled={!!refs[slot]} onClick={() => { approvals.pop(); change(next) }}>移除此项</Button>}
      </div>
      {validate && missing && <Typography.Text type="danger">请选择前置审批类型</Typography.Text>}
      {needsFile && fields([{ key: slot, title: '审批号', value: item.code, write: v => { item.code = String(v) } }])}
      {(needsFile || refs[slot]) && file(slot)}
      {refs[slot] && <p className="subtle">变更审批类型前，请先解除审批文件的关联。</p>}
    </div>
  }
  const extras = ['holding_photo', 'commitment_letter', 'business_name_change_letter', 'party_building_confirmation_letter',
    'promise_video', 'authenticity_responsibility_letter', 'authenticity_commitment_letter', 'website_construction_proposal']
  const other = kind === 'combined' || draft.state === 'refill' ? ['subject_other_materials', 'applets_other_materials'] : []
  function submit(action: string) {
    void run(async saved => {
      try {
        await api<Progress>(`${path}/actions`, { method: 'POST', body: { id: saved.id, revision: saved.revision, action } })
        exit()
      } catch (cause) {
        if (cause instanceof ApiError && cause.code === 409) throw cause
        exit(errorText(cause) + '。请核对最新办理进度。')
      }
    })
  }
  return <div className="filing">
    <div className="filing-bar">
      <Space><Button type="text" icon={<ArrowLeftOutlined />} aria-label="返回办理首页" disabled={busy || (!!failedUpdate && !stale)} onClick={() => stale ? setReload(true) : void run(async () => exit())} />
        <h2>{kinds[kind]}</h2><Tag>{states[draft.state]}</Tag></Space>
      <span role="status" className="subtle">{status}{status !== '材料已入库' && <> · {draft.updated_by} · {stamp(draft.updated_at)}</>}</span>
    </div>
    <Steps responsive={false} size="small" current={step - 1} items={titles.map(title => ({ title }))} />
    {kind === 'combined' && draft.state === 'refill' && current?.auth_passed && <Alert type="info" title="认证已通过，本次仅补交备案资料。修改认证资料不会影响已通过的认证。" />}
    {current?.reason && <Alert type="warning" title={current.reason} />}
    {current?.hints?.map((h, i) => <Alert key={i} type="error" title={h.key_name + ' · ' + h.error} description={h.suggest}
      action={<Button disabled={locked} onClick={() => go(hintStep(h.key_name))}>前往修改</Button>} />)}
    {!view && <Alert type="info" title="可上传并沿用已关联材料。查看原件或复用其他资料，请联系工作空间所有者授权。" />}
    {error && <Alert type="error" title={error} description={stale && '已保留当前输入供核对。重新加载会放弃本地修改。'}
      action={<Space>
        {failedUpdate && !stale && <Button disabled={busy} onClick={cancelUpdate}>取消本次操作</Button>}
        <Button disabled={busy} onClick={() => stale ? setReload(true) : void retry()}>{stale ? '重新加载' : '重试保存'}</Button>
      </Space>} />}
    {feedback}
    <section className="panel filing-editor">
      <fieldset disabled={locked} inert={locked}>
        <div ref={area}>
          {step === 1 && <div className="filing-section">
            {kind === 'combined' && <p>认证主体类型随单位性质确定 · {subjectName || '请选择单位性质'}</p>}
            {auth && !filing && <><h2>微信认证主体</h2><p>{wx.subject || '微信暂未返回主体名称'}</p>{fields(authFields(1, f, dict, wx, rename))}</>}
            {filing && <>
              <p className="subtle">更换主体资料、证件类型或号码，将解除原人员、相关证件和核验关联。</p>
              {profile('subject')}
            </>}
            {(!personal || refs.license) && file('license')}
            {personal && filing && file('residence_permit')}
            {auth && multiple('qualification_other')}
            <p className="subtle">证明上传后会自动入库。完整的主体与负责人资料也会长期保存，工作空间内获授权的成员可接续办理。</p>
          </div>}
          {step === 2 && <div className="filing-section">
            <p className="subtle">更换姓名、证件类型或证件号码后，请重新提供相应身份信息和证件，并重新核验。</p>
            {auth && profile('contact')}
            {filing && <>
              {!personal && <>
                <Checkbox checked={!!sub.legal_person_info} onChange={e => {
                  if (e.target.checked) sub.legal_person_info = {}
                  else delete sub.legal_person_info
                  clearLegalPersonRefs(refs)
                  change(next)
                }}>法定代表人与主体负责人不同</Checkbox>
                {sub.legal_person_info && profile('legal_person')}
              </>}
              {personal && <p>个人主体信息应与主体负责人一致。</p>}
              {(['subject', 'applet'] as const).map(prefix => <div key={prefix}>
                {profile(prefix + '_principal')}
                {file(prefix + '_front')}{file(prefix + '_back')}
                {!personal && file(prefix + '_authorization')}
              </div>)}
            </>}
          </div>}
          {step === 3 && <div className="filing-section">
            {auth && <>
              <h2>认证信息</h2><p>{current?.paid ? '已支付，补件继续原申请。' : '认证费用由商家在微信内自行支付。'}</p>
              {fields(authFields(3, f, dict, wx, rename))}
              {multiple('account_supplemental')}
              {(personal || proof('auth_ident_material')) && multiple('auth_ident_material')}
            </>}
            {filing && <>
              <h2>小程序备案信息</h2>{fields(appFields(f, dict))}
              <h3>前置审批</h3>
              {Array.from({ length: Math.max(1, approvals.length) }, (_, i) => approval(i))}
              {!!approvals.length && approvals.length < approvalTypes.length && approvals.every(a => !!a.type && a.type !== noApproval) &&
                <Button icon={<PlusOutlined />} onClick={() => { approvals.push({ type: 0 }); change(next) }}>添加审批项</Button>}
              <div className="filing-bar"><h3>按地区或补件要求提供其他材料</h3>
                <Button type="link" onClick={() => setExtra(!extra)}>{extra ? '收起' : '展开'}</Button></div>
              {extras.filter(k => extra || proof(k)).map(k => file(k))}
              {other.filter(k => extra || proof(k)).map(multiple)}
            </>}
          </div>}
          {step === 4 && !feedback && <Review subjects={dict.subjects} path={path} appid={appid} draft={draft} submit={submit} busy={busy} go={go} />}
        </div>
      </fieldset>
      <div className="filing-bar filing-footer">
        <Button type="link" disabled={locked} onClick={() => void run(async () => exit())}>保存并退出</Button>
        <Space>
          {step > 1 && <Button disabled={locked} onClick={() => go(step - 1)}>上一步</Button>}
          {step < 4 && <Button type="primary" loading={busy} disabled={locked} onClick={() => go(step + 1, true)}>下一步<ArrowRightOutlined /></Button>}
        </Space>
      </div>
    </section>
    <Modal centered open={!!picker} title={'选择' + label(picker)} width={820} footer={null} onCancel={closePicker} destroyOnHidden>
      <p>仅显示当前工作空间中用途匹配的资料。更换主体或负责人时需要重新提供相符的证件并核验。</p>
      {picker && <MaterialList key={picker} tid={tid} category={materialQuery(picker, refs).category as Category}
        slot={picker} refs={refs} combined={kind === 'combined'} choose={m => { closePicker(); void update({ reuse: { [picker]: m.id } }) }} />}
    </Modal>
    <Modal centered open={blocker.state === 'blocked'} title="离开当前申请？" onCancel={stay}
      closable={!busy} mask={{ closable: !busy }} keyboard={!busy}
      footer={<Space>
        <Button disabled={busy} onClick={stay}>继续编辑</Button>
        <Button danger disabled={busy} onClick={blocker.proceed}>放弃并离开</Button>
        {!stale && <Button type="primary" loading={busy} onClick={() => void retry(blocker.proceed)}>保存并离开</Button>}
      </Space>}>
      <p>申请有尚未确认保存的修改。放弃后，未保存的输入将丢失。</p>
      {error && <Alert type="error" title={error} />}
    </Modal>
    <Modal centered open={reload} title="重新加载申请" cancelText="取消" okText="重新加载" onCancel={() => setReload(false)} onOk={() => exit()}>
      将放弃未保存的本地输入，返回办理首页核对最新进度。
    </Modal>
  </div>
}
