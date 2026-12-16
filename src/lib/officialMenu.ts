export interface MenuButton {
  name: string
  type?: string
  url?: string
  key?: string
  appid?: string
  pagepath?: string
  media_id?: string
  article_id?: string
  sub_button?: MenuButton[]
}
export interface MenuRule { tag_id?: string; client_platform_type?: string }
export interface MenuOnline { button: MenuButton[]; matchrule?: MenuRule; menuid?: string; unsupported?: boolean }
export interface MenuDraft extends MenuOnline {
  id?: string
  version: number
  name: string
  kind: 'default' | 'conditional'
  published_version?: number
  updated_by?: string
  updated_at?: string
}
export interface MenuLive { menu?: MenuOnline; conditionalmenu?: MenuOnline[]; manual?: unknown; revision: string }
export interface MenuTag { id: string; name: string }
export interface MenuPending {
  id: string
  transferred?: boolean
  action?: string
  stage?: string
  draft?: MenuDraft
  old_id?: string
  new_id?: string
  before?: string[]
}
export interface MenuState { drafts: MenuDraft[]; pending?: MenuPending }
export interface MenuOperation {
  id?: string
  version?: number
  pending_id?: string
  name?: string
  kind?: string
  action?: string
  revision?: string
  menuid?: string
}

export type MenuPath = [number] | [number, number]
export function menuAt(button: MenuButton[], [i, j]: MenuPath) {
  return j === undefined ? button[i] : button[i]?.sub_button?.[j]
}

export function moveMenu(button: MenuButton[], selected: MenuPath, from: MenuPath, to: MenuPath) {
  const child = from.length === 2
  const start = from[child ? 1 : 0]!
  const end = to[child ? 1 : 0]!
  if (from.length !== to.length || (child && from[0] !== to[0]) || start === end || !menuAt(button, to)) {
    return { button, selected }
  }
  const siblings = child ? button[from[0]].sub_button! : button
  const sorted = [...siblings]
  sorted.splice(end, 0, ...sorted.splice(start, 1))
  const next: MenuPath = [...selected]
  if (!child) next[0] = sorted.indexOf(button[selected[0]])
  else if (selected[0] === from[0] && selected[1] !== undefined) next[1] = sorted.indexOf(siblings[selected[1]])
  return {
    button: child ? button.map((b, i) => i === from[0] ? { ...b, sub_button: sorted } : b) : sorted,
    selected: next,
  }
}

export function changeAction(b: MenuButton, type: string): MenuButton {
  return type === b.type ? b : { name: b.name, type }
}

export const menuBytes = (value = '') => new TextEncoder().encode(value).length
export interface MenuError { field: string; path?: MenuPath; message: string }

function buttonError(b: MenuButton, path: MenuPath, publish: boolean): MenuError | undefined {
  const error = (field: string, message: string) => ({ field, path, message })
  const limit = path.length === 1 ? 16 : 60
  if (menuBytes(b.name) > limit) return error('name', '名称最多 ' + limit + ' 字节')
  if (publish && !b.name.trim()) return error('name', '请填写菜单名称')
  if (b.sub_button?.length) {
    for (const [i, child] of b.sub_button.entries()) {
      const issue = buttonError(child, [path[0], i], publish)
      if (issue) return issue
    }
    return
  }
  if (menuBytes(b.key) > 128) return error('key', '事件 Key 最多 128 字节')
  if (menuBytes(b.url) > 1024) return error('url', '网页链接最多 1024 字节')
  if (!publish) return
  switch (b.type) {
    case undefined: case '': return error('type', '请选择点击动作')
    case 'miniprogram': case 'view':
      if (b.type === 'miniprogram') {
        if (!b.appid?.trim()) return error('appid', '请填写小程序 AppID')
        if (!b.pagepath?.trim()) return error('pagepath', '请填写页面路径')
      }
      if (!b.url || !/^https?:\/\//i.test(b.url) || !URL.canParse(b.url)) return error('url', '请输入有效的 HTTP(S) 链接')
      break
    case 'media_id':
      if (!b.media_id?.trim()) return error('media_id', '请填写永久素材 ID')
      break
    case 'article_id': case 'article_view_limited':
      if (!b.article_id?.trim()) return error('article_id', '请填写已发布图文 ID')
      break
    default:
      if (!b.key?.trim()) return error('key', '请填写事件 Key')
  }
}

export function validateMenu(draft: MenuDraft, publish: boolean): MenuError | undefined {
  if (draft.kind === 'conditional') {
    const { tag_id, client_platform_type } = draft.matchrule ?? {}
    if (tag_id && !/^[1-9]\d*$/.test(tag_id)) return { field: 'tag_id', message: '粉丝标签 ID 必须为正整数' }
    if (publish && !tag_id && !client_platform_type) return { field: 'tag_id', message: '发布前请至少选择一项匹配条件' }
  }
  if (publish && !draft.button.length) return { field: 'add', message: '请添加一级菜单' }
  for (const [i, b] of draft.button.entries()) {
    const issue = buttonError(b, [i], publish)
    if (issue) return issue
  }
}
