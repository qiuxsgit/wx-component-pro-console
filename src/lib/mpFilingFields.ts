import { clearSubject, combinedCustomerType, editPerson, invoices, person, type CombinedData, type Dictionaries, type District, type Identity, type Kind, type PersonSlot, type Refs, type Wechat } from './mpFiling'

type Value = string | number | number[]
export interface Field {
  key: string; title: string; value?: Value | null; write: (v: Value) => void
  choices?: { label: string; value: string | number }[]
  multiple?: boolean; optional?: boolean; readOnly?: boolean; numeric?: boolean; hint?: string
  check?: (s: string) => string | undefined
}
const email = (s: string) => /^[^\s@]+@[^\s@]+$/.test(s) ? undefined : '请填写有效的邮箱地址'
const mobile = (s: string) => /^1\d{10}$/.test(s) || /^\*{4}\d{4}$/.test(s) ? undefined : '请填写完整的 11 位手机号'
const dateCheck = (end: boolean) => (s: string) => {
  if (end && s === '长期') return
  const date = new Date(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6))
  const now = new Date()
  if (!/^\d{8}$/.test(s) || date.getDate() !== +s.slice(6) || date.getMonth() + 1 !== +s.slice(4, 6)) return '请按年月日填写 8 位有效日期'
  if (!end && date > now) return '起始日期不能晚于今天'
  if (end && date.getTime() <= now.setMonth(now.getMonth() + 3)) return '证件剩余有效期须大于三个月'
}
export const mask = (s: string) => /^\*{4}(.{4})?$/.test(s)
export function fieldError(f: Field) {
  const s = String(f.value ?? '').trim()
  if (!s || !f.value) return f.optional ? undefined : '请填写' + f.title
  if (f.choices && ![f.value].flat().every(x => f.choices!.some(c => c.value === x))) return '请重新选择' + f.title
  return f.check?.(s)
}
function field<T extends object>(obj: T, key: keyof T & string, title: string, options: Partial<Field> = {}): Field {
  return { key, title, value: obj[key] as Value, write: v => Object.assign(obj, { [key]: v }), ...options }
}
const choices = (values: Record<number, string>) => Object.entries(values).map(([n, label]) => ({ label, value: Number(n) }))
const districts = (list?: District[]) => (list ?? []).map(({ code, name }) => ({ value: String(code), label: name }))

// 资料库无办理权限时不访问账号字典，允许按已有微信资料录入代码。
export function profileFields(slot: string, f: CombinedData, refs: Refs, dict?: Partial<Dictionaries>, wx?: Wechat, kind?: Kind): Field[] {
  const { base_info: b, organize_info: org } = f.icp_subject
  const subjects = dict?.subjects ?? []
  const personal = subjects.find(o => o.name === '个人')?.type
  function certs(type?: number) {
    if (!dict) return { numeric: true, hint: '微信证件类型代码' }
    return { choices: (dict.certificates ?? []).filter(c => c.subject_type === type).map(c => ({ label: c.name, value: c.type })) }
  }
  if (slot === 'subject') {
    const cities = dict?.districts?.find(o => String(o.code) === b.province)?.sub_list
    const areas = cities?.find(o => String(o.code) === b.city)?.sub_list
    const available = subjects.filter(o => (wx?.principal_type === undefined || (wx.principal_type === 0) === (o.type === personal)) &&
      (kind !== 'combined' || combinedCustomerType(o.name) !== undefined))
    return [
      field(b, 'name', '主体名称', { readOnly: !!wx?.subject && b.name === wx.subject,
        write: v => { b.name = String(v); delete org.certificate_number; clearSubject(f, refs) },
        check: s => wx?.subject && s !== wx.subject ? '请使用与微信主体一致的名称' : undefined }),
      field(b, 'type', '单位性质', {
        ...(dict ? { choices: available.map(o => ({ label: o.name, value: o.type })) } : { numeric: true, hint: '微信单位性质代码' }),
        write: v => {
          b.type = Number(v)
          delete org.certificate_type
          delete org.certificate_number
          clearSubject(f, refs)
          const name = subjects.find(o => o.type === b.type)?.name
          if (kind === 'combined') f.auth_data.customer_type = combinedCustomerType(name)
        },
      }),
      field(org, 'certificate_type', '主体证件类型', { ...certs(b.type), write: v => {
        org.certificate_type = Number(v)
        delete org.certificate_number
        clearSubject(f, refs)
      } }),
      field(org, 'certificate_number', '主体证件号码', { write: v => { org.certificate_number = String(v); clearSubject(f, refs) } }),
      field(org, 'certificate_address', '证件地址'),
      field(b, 'province', '省份', { choices: dict && districts(dict.districts), hint: !dict ? '微信省份代码' : undefined,
        write: v => { b.province = String(v); delete b.city; delete b.district } }),
      field(b, 'city', '城市', { choices: dict && districts(cities), hint: !dict ? '微信城市代码' : undefined,
        write: v => { b.city = String(v); delete b.district } }),
      field(b, 'district', '区县', { choices: dict && districts(areas), hint: !dict ? '微信区县代码' : undefined }),
      field(b, 'address', '通信地址'), field(b, 'comment', '主体备注', { optional: true }),
    ]
  }
  if (slot === 'contact') {
    const c = f.auth_data.contact_info
    return [
      field(c, 'name', '姓名', { write: v => {
        if (c.name) { delete c.email; delete c.mobile }
        c.name = String(v)
      } }),
      field(c, 'email', '电子邮箱', { check: email }), field(c, 'mobile', '联系电话', { optional: !!kind, check: mobile, hint: kind ? '填写后可保存为联系人资料' : '' }),
    ]
  }
  if (slot === 'legal_person') {
    const legal = f.icp_subject.legal_person_info!
    return [
      field(legal, 'name', '姓名', { write: v => { legal.name = String(v); delete legal.certificate_number } }),
      field(legal, 'certificate_number', '证件号码'),
    ]
  }
  const role = slot as PersonSlot
  const p = person(f, role)
  const info = (key: keyof typeof p, title: string, opts: Partial<Field> = {}) => field(p, key, title, {
    ...opts, write: v => editPerson(f, refs, role, key, key === 'certificate_type' ? Number(v) : String(v)),
  })
  return [
    info('name', '姓名'), info('certificate_type', '证件类型', certs(personal)),
    info('certificate_number', '证件号码'), info('mobile', '联系电话', { check: mobile }),
    info('email', '电子邮箱', { check: email }), info('emergency_contact', '应急联系电话', { check: mobile }),
    info('certificate_validity_date_start', '证件有效期起始日', { hint: '如 20200101', check: dateCheck(false) }),
    info('certificate_validity_date_end', '证件有效期截止日', { hint: '如 20300101 或 长期', check: dateCheck(true) }),
  ]
}


export function identityOptions(tree: Identity[], path = ''): { value: string; label: string; requirement?: string }[] {
  return tree.flatMap(node => node.node_list?.length ? identityOptions(node.node_list, path + node.name + ' / ') : [
    { value: node.name, requirement: node.leaf_info?.requirement,
      label: path + node.name + (node.leaf_info?.requirement ? ' · ' + node.leaf_info.requirement : '') },
  ])
}
export function authFields(step: number, f: CombinedData, dict: Partial<Dictionaries>, wx: Wechat, rename: boolean): Field[] {
  const auth = f.auth_data
  const personal = wx.principal_type === 0
  if (step === 1) return [
    field(auth, 'customer_type', '认证主体类型', { choices: choices(personal ? { 15: '个人' } : { 1: '企业', 12: '个体工商户' }) }),
  ]
  const inv = auth.invoice_info
  const tax = inv?.electronic ?? inv?.vat
  const fields = [
    field(auth, 'account_name', rename ? '新小程序名称' : '小程序名称', { check: s => rename && s === wx.nickname ? '已认证的小程序请使用新名称' : undefined }),
    field(auth, 'account_name_type', '命名方式', { choices: choices({ 1: '自选词汇', 2: '商标命名' }) }),
    field(auth, 'invoice_info', '发票类型', {
      value: inv?.invoice_type || 1, choices: choices(invoices).filter(o => !personal || o.value !== 4),
      write: v => { auth.invoice_info = { invoice_type: Number(v), ...(v === 2 ? { electronic: {} } : v === 4 ? { vat: {} } : {}) } },
    }),
  ]
  if (tax) fields.push(field(tax, 'id', '纳税人识别号', {
    check: s => mask(s) || [15, 17, 18, 20].includes(s.length) ? undefined : '请填写 15、17、18 或 20 位识别号',
  }), field(tax, 'desc', '发票备注', { optional: true }))
  if (inv?.vat) fields.push(field(inv.vat, 'enterprise_address', '企业地址'), field(inv.vat, 'enterprise_phone', '企业电话'),
    field(inv.vat, 'bank_name', '开户行', { optional: true }), field(inv.vat, 'bank_account', '银行账号', { optional: true }))
  if (personal) fields.push(field(auth, 'auth_identification', '个人认证身份', { optional: true, choices: identityOptions(dict.identities ?? []) }))
  return fields
}
export function appFields(f: CombinedData, dict: Partial<Dictionaries>) {
  const b = f.icp_applets.base_info
  const services = dict.services ?? []
  return [
    field(b, 'service_content_types', '服务内容', { multiple: true, hint: '选择 1 至 5 项二级服务',
      choices: services.filter(o => o.parent_type).map(o => ({ label: [services.find(t => t.type === o.parent_type)?.name, o.name].filter(Boolean).join(' / '), value: o.type })),
      check: () => (b.service_content_types?.length ?? 0) > 5 ? '最多选择 5 项' : undefined }),
    field(b, 'comment', '经营和服务内容', { hint: '请用 20 至 200 字说明经营和服务内容',
      check: s => [...s].length < 20 || [...s].length > 200 ? '请填写 20 至 200 字' : undefined }),
  ]
}
