export const kinds = { combined: '认证与备案二合一', auth: '微信认证', annual: '认证年审', icp: '小程序备案' }
export type Kind = keyof typeof kinds
export const states: Record<string, string> = {
  draft: '草稿', preparing: '核验准备', submitting: '正在提交', authorizing: '待管理员授权', paying: '待支付',
  paid: '已支付', auth_review: '微信认证审核中', auth_passed: '认证已通过，等待备案', icp_review: '备案初审中',
  bureau_review: '管局审核中', refill: '待补件', unknown: '提交结果待核实', passed: '已通过', failed: '未通过',
  closed: '已结束', discarded: '已取消',
}
export const icpStates: Record<number, string> = {
  2: '平台审核中', 3: '平台审核驳回', 4: '管局审核中', 5: '管局审核驳回', 6: '已备案', 1024: '未备案',
  1025: '待完善资料', 1026: '待完善类目', 1027: '待完善资料和类目', 1028: '待认证', 1029: '待完善资料和认证',
  1030: '待完善类目和认证', 1031: '待完善资料、类目和认证',
}
export const sms: Record<number, string> = { 1: '请负责人按短信指引完成核验', 2: '短信核验已完成', 3: '短信核验超时，请刷新进度' }
export const profiles: Record<string, string> = {
  subject: '主体资料', contact: '认证联系人', subject_principal: '主体负责人', applet_principal: '小程序负责人', legal_person: '法定代表人',
}
export const files: Record<string, string> = {
  license: '主体证照（营业执照等）', qualification_other: '其他资质证明', account_supplemental: '命名证明', auth_ident_material: '认证身份证明',
  subject_front: '主体负责人证件正面', subject_back: '主体负责人证件反面', subject_authorization: '主体负责人授权书',
  applet_front: '小程序负责人证件正面', applet_back: '小程序负责人证件反面', applet_authorization: '小程序负责人授权书',
  residence_permit: '居住证', holding_photo: '手持证件照', approval: '前置审批文件', commitment_letter: '承诺书',
  business_name_change_letter: '企业更名函', party_building_confirmation_letter: '党建确认函', promise_video: '承诺视频',
  authenticity_responsibility_letter: '真实性责任书', authenticity_commitment_letter: '真实性承诺书',
  website_construction_proposal: '网站建设方案书', subject_other_materials: '主体其他附件', applets_other_materials: '小程序其他附件',
}
export const label = (slot: string) => profiles[slot] || files[slot.split(':')[0]] || slot
export const stamp = (s: string) => new Date(s).toLocaleString('zh-CN', { hour12: false })
export const invoices: Record<number, string> = { 1: '不开发票', 2: '电子发票', 4: '增值税专票（数电）' }
export type PersonSlot = 'subject_principal' | 'applet_principal'
export type Person = {
  name?: string; mobile?: string; email?: string; emergency_contact?: string; certificate_type?: number
  certificate_number?: string; certificate_validity_date_start?: string; certificate_validity_date_end?: string
}
export interface CombinedData {
  auth_data: {
    customer_type?: number; contact_info: Pick<Person, 'name' | 'email' | 'mobile'>
    account_name?: string; account_name_type?: number; auth_identification?: string
    invoice_info?: { invoice_type: number; electronic?: { id?: string; desc?: string }
      vat?: { id?: string; desc?: string; enterprise_phone?: string; enterprise_address?: string; bank_name?: string; bank_account?: string } }
  }
  icp_subject: {
    base_info: { type?: number; name?: string; province?: string; city?: string; district?: string; address?: string; comment?: string }
    organize_info: { certificate_type?: number; certificate_number?: string; certificate_address?: string }
    principal_info: Person; legal_person_info?: Pick<Person, 'name' | 'certificate_number'>
  }
  icp_applets: { base_info: { service_content_types?: number[] | null; comment?: string; nrlx_details?: { type: number; code?: string }[] | null }
    principal_info: Person }
}
export interface Wechat {
  subject?: string; nickname?: string; principal_type?: number; checked_at: string; verified?: boolean; annual?: boolean
  annual_begin?: number; annual_end?: number; icp_status?: number; available?: number; is_canceling?: boolean
  record_number?: string; sms_verify_status?: number; auth_error?: string; icp_error?: string
}
export type Refs = Record<string, string>
export interface Draft {
  id: string; kind: Kind; step: number; revision: number; state: string; updated_at: string; updated_by: string
  form: CombinedData; refs: Refs
}
export interface Progress extends Omit<Draft, 'step' | 'form' | 'refs'> {
  actions: string[] | null; reason?: string; paid: boolean; auth_passed: boolean; sms_verify_status?: number
  verification?: 'waiting' | 'verified' | 'failed' | 'expired'; verify_at?: string; verify_url?: string; auth_url?: string; pay_url?: string
  hints?: { key_name: string; error: string; suggest: string }[]; draft?: Draft
}
export interface Overview {
  ownership: string; manage: boolean; view: boolean; delete: boolean; current?: Progress; history: Progress[]
  wechat: Wechat; actions: Kind[]; blocked: Partial<Record<Kind, string>>; warning?: string
}
export type Category = 'subject' | 'person' | 'file'
export interface Material {
  id: string; name: string; purpose: string; category: Category; state: string; updated_at: string; content_type?: string
  size?: number; form?: CombinedData; url?: string; applications?: string[]; hidden?: number; bound?: boolean; revision?: number
}
export interface Option { name: string; type: number; remark?: string; parent_type?: number; subject_type?: number }
export interface District { name: string; code: number; sub_list?: District[] }
export interface Identity { name: string; node_list?: Identity[]; leaf_info?: { requirement: string } }
export interface Dictionaries {
  subjects: Option[]; certificates: Option[]; districts: District[]; services: Option[]; approvals: Option[]; identities: Identity[]
}
export function combinedCustomerType(name?: string) {
  if (name === '个人') return 15
  if (name === '企业') return 1
  if (name === '个体工商户') return 12
}

export function emptyForm(kind?: Kind, wx?: Wechat): CombinedData {
  return {
    auth_data: kind && kind !== 'icp' ? {
      customer_type: kind === 'combined' ? undefined : wx?.principal_type === 0 ? 15 : 1, contact_info: {}, account_name_type: 1,
      account_name: kind === 'auth' && wx?.verified ? '' : wx?.nickname, invoice_info: { invoice_type: 1 },
    } : { contact_info: {} },
    icp_subject: { base_info: kind === 'combined' || kind === 'icp' ? { name: wx?.subject } : {}, organize_info: {}, principal_info: {} },
    icp_applets: { base_info: {}, principal_info: {} },
  }
}

export function person(f: CombinedData, slot: PersonSlot) {
  return (slot === 'subject_principal' ? f.icp_subject : f.icp_applets).principal_info
}

// 姓名、证件类型和号码决定身份。空白资料首次补齐时保留刚填的联系方式。
export function editPerson(f: CombinedData, refs: Refs, slot: PersonSlot, key: keyof Person, value: string | number) {
  const old = person(f, slot)
  const prefix = slot.split('_')[0]
  const proof = [prefix + '_front', prefix + '_back', prefix + '_authorization', 'holding_photo']
  if (slot === 'subject_principal' && !f.icp_subject.legal_person_info) proof.push('applet_authorization')
  if (['name', 'certificate_type', 'certificate_number'].includes(key) && old[key] !== value) {
    if (old.certificate_number || old[key] || proof.some(k => refs[k])) {
      const target = slot === 'subject_principal' ? f.icp_subject : f.icp_applets
      target.principal_info = { name: old.name, certificate_type: old.certificate_type }
    }
    for (const k of proof) delete refs[k]
  }
  delete refs[slot]
  Object.assign(person(f, slot), { [key]: value })
}

export function clearLegalPersonRefs(refs: Refs) {
  delete refs.legal_person
  delete refs.subject_authorization
  delete refs.applet_authorization
}

export function clearSubject(f: CombinedData, refs: Refs) {
  f.auth_data.contact_info = {}
  f.icp_subject.principal_info = {}
  f.icp_applets.principal_info = {}
  delete f.icp_subject.legal_person_info
  for (const key of [...Object.keys(profiles), 'license', 'residence_permit', 'holding_photo', 'subject_front', 'subject_back', 'subject_authorization',
    'applet_front', 'applet_back', 'applet_authorization']) delete refs[key]
}

export function hintStep(key: string) {
  if (/principal|legal_person|contact|负责人|联系人|法人/.test(key)) return 2
  if (/icp_subject|qualification|license|营业执照|主体/.test(key)) return 1
  return 3
}

export function materialQuery(slot: string, refs: Refs) {
  const purpose = slot.split(':')[0]
  const category: Category = purpose === 'subject' ? 'subject' : profiles[purpose] ? 'person' : 'file'
  const params: Record<string, string> = { category, purpose }
  if (category === 'file') {
    if (refs.subject) params.subject_id = refs.subject
    const person = purpose.startsWith('subject_') ? refs.subject_principal
      : purpose.startsWith('applet_') || purpose === 'holding_photo' ? refs.applet_principal : undefined
    if (person) params.person_id = person
  }
  return params
}

export function requiresAuthorization(f: CombinedData, prefix: 'subject' | 'applet') {
  const legal = f.icp_subject.legal_person_info ?? f.icp_subject.principal_info
  const principal = person(f, `${prefix}_principal`)
  const a = legal.certificate_number ?? ''
  const b = principal.certificate_number ?? ''
  // 部分号码只能核对尾号，提交时服务端会核对完整证件。
  return legal.name !== principal.name || (a.startsWith('****') || b.startsWith('****') ? a.slice(-4) !== b.slice(-4) : a !== b)
}

// 已经进入核对页的草稿仍可能因资料库删除而缺项。完整备案资料保存后服务端会自动建立对应引用。
export function missingStep(d: Draft, wx: Wechat, subjects?: Option[]) {
  const { refs, kind, form: { auth_data: auth } } = d
  const filing = kind === 'icp' || kind === 'combined'
  const subject = subjects?.find(o => o.type === d.form.icp_subject.base_info.type)
  const organization = wx.principal_type !== undefined ? wx.principal_type !== 0
    : kind === 'icp' ? subject && subject.name !== '个人' : auth.customer_type !== 15
  if (organization && !refs.license || filing && !refs.subject) return 1
  if (kind !== 'icp' && (!auth.contact_info.name || !auth.contact_info.email)) return 2
  if (filing && ['subject_principal', 'applet_principal', 'subject_front', 'subject_back', 'applet_front', 'applet_back'].some(k => !refs[k])) return 2
  if (filing && organization) {
    const legal = d.form.icp_subject.legal_person_info
    if (legal && (!legal.name || !legal.certificate_number)) return 2
    if (requiresAuthorization(d.form, 'subject') && !refs.subject_authorization ||
        requiresAuthorization(d.form, 'applet') && !refs.applet_authorization) return 2
  }
  if (auth.auth_identification && !Object.keys(refs).some(k => k.startsWith('auth_ident_material:'))) return 3
  if (filing && d.form.icp_applets.base_info.nrlx_details?.some((a, i) => a.code && !refs['approval:' + i])) return 3
}
