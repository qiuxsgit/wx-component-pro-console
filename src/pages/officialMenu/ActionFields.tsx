import {
  AppstoreOutlined, CameraOutlined, EnvironmentOutlined, FolderOpenOutlined, LinkOutlined,
  PictureOutlined, QrcodeOutlined, ReadOutlined, ScanOutlined, SelectOutlined, SendOutlined, WechatOutlined,
} from '@ant-design/icons'
import { AutoComplete, Button, Input, Modal, Segmented } from 'antd'
import { useId, useState } from 'react'
import { workspacePath, type WeChatAccount } from '../../lib/model'
import { changeAction, type MenuButton } from '../../lib/officialMenu'
import { contentPath, contentQuery, type ContentItem } from '../../lib/officialContent'
import { useRequest } from '../../lib/useRequest'
import { ContentList, useContentList } from '../officialContent/ContentList'

export const groups = [
  ['跳转', [['view', '网页', LinkOutlined], ['miniprogram', '小程序', AppstoreOutlined], ['article_view_limited', '已发布图文', ReadOutlined]]],
  ['发送', [['article_id', '已发布图文', SendOutlined], ['media_id', '永久素材', FolderOpenOutlined], ['location_select', '位置', EnvironmentOutlined]]],
  ['事件', [['click', '点击', SelectOutlined], ['scancode_push', '扫码', ScanOutlined], ['scancode_waitmsg', '扫码等消息', QrcodeOutlined]]],
  ['图片', [['pic_sysphoto', '拍照', CameraOutlined], ['pic_photo_or_album', '拍照或相册', PictureOutlined], ['pic_weixin', '微信相册', WechatOutlined]]],
] as const

export function ContentPicker({ tenant, appid, media, fixedKind, choose, close }: {
  tenant: string; appid: string; media: boolean; fixedKind?: string; choose: (id: string) => void; close: () => void
}) {
  const [kind, setKind] = useState(fixedKind ?? 'image')
  const [page, setPage] = useState(1)
  const path = contentPath(tenant, appid)
  const [result, reload] = useContentList<ContentItem>(media ? contentQuery(`${path}/materials`, { type: kind }) : `${path}/published`,
    path, media ? 'materials' : 'records', page, 8)
  return <Modal centered open title={media ? '选择永久素材' : '选择已发布图文'} onCancel={close} footer={null}>
    {media && !fixedKind && <Segmented value={kind} onChange={value => { setKind(value); setPage(1) }}
      options={[{ label: '图片', value: 'image' }, { label: '语音', value: 'voice' }, { label: '视频', value: 'video' }]} />}
    <ContentList result={result} reload={reload} page={page} setPage={setPage} limit={8} empty="暂无可选内容，可返回手填 ID">{items =>
      items.map(item => {
        const id = media ? item.media_id : item.article_id
        return id && <Button block type="text" key={id} title={id} className="om-choice" onClick={() => choose(id)}>
          {item.articles?.[0]?.title || item.title || item.name || id}
        </Button>
      })}
    </ContentList>
  </Modal>
}

export function ActionFields({ item, update, readOnly, tenant, appid }: {
  item: MenuButton; update: (item: MenuButton) => void; readOnly: boolean; tenant: string; appid: string
}) {
  const group = useId()
  const [picker, setPicker] = useState(false)
  const mini = item.type === 'miniprogram'
  const [accounts] = useRequest<{ items: WeChatAccount[] }>(mini && !readOnly ? `${workspacePath(tenant)}/authorizers` : null)
  const options = accounts.status === 'success' ? accounts.data.items.filter(a => a.account_type === 2 && a.auth_status === 1)
    .map(a => ({ value: a.appid, label: a.nick_name + ' · ' + a.appid })) : []
  function field(key: 'url' | 'key' | 'media_id' | 'article_id' | 'pagepath', label: string) {
    const pick = key === 'media_id' || key === 'article_id'
    return <div data-field={key}>
      <div className="om-label"><label htmlFor={group + key}>{label}</label>
        {pick && !readOnly && <Button size="small" type="link" onClick={() => setPicker(true)}>从本账号选择</Button>}
      </div>
      <Input id={group + key} value={item[key] ?? ''} readOnly={readOnly} onChange={e => update({ ...item, [key]: e.target.value })} />
      {pick && picker && !readOnly && <ContentPicker tenant={tenant} appid={appid} media={key === 'media_id'}
        close={() => setPicker(false)} choose={id => { update({ ...item, [key]: id }); setPicker(false) }} />}
    </div>
  }
  return <>
    <div className="om-label">点击动作</div>
    <div role="radiogroup" aria-label="点击动作" data-field="type">
      {groups.map(([name, actions]) => <div className="om-actions" key={name}>
        <small>{name}</small>
        {actions.map(([type, label, Icon]) => <label key={type} title={name + label}>
          <input type="radio" name={group} value={type} aria-label={name + label} disabled={readOnly} checked={item.type === type}
            onChange={() => update(changeAction(item, type))} />
          <span><Icon />{label}</span>
        </label>)}
      </div>)}
    </div>
    {mini && <>
      <div className="om-label">小程序 AppID</div>
      <div data-field="appid"><AutoComplete aria-label="小程序 AppID" disabled={readOnly} value={item.appid ?? ''} options={options}
        placeholder="选择已授权小程序或手填 AppID" onChange={appid => update({ ...item, appid })} /></div>
      {accounts.status === 'error' && <small>小程序列表加载失败，可手填 AppID。</small>}
      {field('pagepath', '页面路径')}
    </>}
    {mini || item.type === 'view' ? field('url', mini ? '备用网页' : '网页链接') :
      item.type === 'media_id' ? field('media_id', '永久素材 ID') :
      item.type === 'article_id' || item.type === 'article_view_limited' ? field('article_id', '已发布图文 ID') :
      item.type ? field('key', '事件 Key') : null}
  </>
}
