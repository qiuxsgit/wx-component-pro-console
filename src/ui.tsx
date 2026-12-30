import { BellOutlined, UserOutlined, WechatOutlined } from '@ant-design/icons'
import { Alert, Avatar, Button, Modal, Space, Spin, Typography } from 'antd'
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { useMatch, useNavigate } from 'react-router-dom'
import brand from './assets/brand.png'
import { ApiError, errorText, getSiteBrand } from './lib/api'
import { wechatType, type Account, type WeChatAccount } from './lib/model'

type WeChatInfo = { url: string; name: string; guide: string }
const defaultBrand: { showAgencyAds?: boolean; name: string; icon: string; publicURL?: string; integrationOrigin?: string; mcpOrigin?: string; wechat?: WeChatInfo } = { name: '微信工作台', icon: brand }
const BrandContext = createContext(defaultBrand)

export function BrandProvider({ children }: { children: ReactNode }) {
  const [siteBrand, setSiteBrand] = useState(defaultBrand)

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    void getSiteBrand(signal).then(settings => {
      if (signal.aborted) return
      const name = settings.platform_name || defaultBrand.name
      setSiteBrand({ name, showAgencyAds: settings.show_agency_ads === true, icon: defaultBrand.icon, publicURL: settings.public_url, integrationOrigin: settings.integration_origin, mcpOrigin: settings.project_mcp_origin || settings.console_url })
      function loadImage(url: string | null, apply: (src: string) => void) {
        if (!url) return
        const image = new Image()
        image.onload = () => { if (!signal.aborted) apply(image.src) }
        image.src = url
      }
      loadImage(settings.icon_url, icon => setSiteBrand(current => ({ ...current, icon })))
      loadImage(settings.wechat_qrcode_url, url => setSiteBrand(current => ({
        ...current, wechat: { url, name: settings.wechat_name, guide: settings.wechat_guide },
      })))
    }).catch(() => {
      // 品牌配置或图标暂时不可用时，继续使用已有的默认显示。
    })
    return () => controller.abort()
  }, [])

  useEffect(() => {
    document.title = siteBrand.name
    const favicon = document.querySelector<HTMLLinkElement>('link[rel="icon"]')
    if (favicon) favicon.href = siteBrand.icon
  }, [siteBrand])

  return <BrandContext.Provider value={siteBrand}>{children}</BrandContext.Provider>
}

export function useBrand() { return useContext(BrandContext) }

export function Brand() {
  const { name, icon } = useBrand()
  return <div className="brand"><img src={icon} width={29} height={29} alt="" /><span title={name}>{name}</span></div>
}

export function AccountIdentity({ account }: { account: Account }) {
  const nickname = account.nickname?.trim()
  const phone = `${account.phone.slice(0, 3)}****${account.phone.slice(-4)}`
  return <span className="account-identity">
    <Avatar size={27} className="account-identity-avatar" style={{ fontSize: nickname ? 12 : 14 }}
      aria-hidden icon={nickname ? undefined : <UserOutlined />}>
      {nickname && Array.from(nickname)[0]}
    </Avatar>
    <span className="account-identity-text">
      {nickname && <strong title={nickname}>{nickname}</strong>}
      <span className={nickname ? 'account-identity-phone' : undefined}>{phone}</span>
    </span>
  </span>
}

export function FollowWeChat({ wechat }: { wechat?: WeChatInfo }) {
  const [open, setOpen] = useState(false)
  if (!wechat) return null
  const name = wechat.name || '微信公众号'
  return <>
    <Button type="text" className="follow-wechat" icon={<WechatOutlined aria-hidden />}
      aria-haspopup="dialog" onClick={() => setOpen(true)}>关注公众号</Button>
    <Modal centered width={340} title={name} open={open} onCancel={() => setOpen(false)} footer={null}>
      <div className="follow-wechat-content">
        {open && <FollowCode wechat={wechat} />}
      </div>
    </Modal>
  </>
}

function FollowCode({ wechat }: { wechat: WeChatInfo }) {
  const [replacement, setReplacement] = useState<string>()
  async function refresh() {
    if (replacement !== undefined) return setReplacement('')
    try {
      const site = await getSiteBrand(AbortSignal.timeout(10000))
      setReplacement(site.wechat_qrcode_url === wechat.url ? '' : site.wechat_qrcode_url || '')
    } catch {
      setReplacement('')
    }
  }
  if (replacement === '') return <Typography.Text type="danger">二维码加载失败，请稍后重试。</Typography.Text>
  return <>
    <img src={replacement ?? wechat.url} onError={refresh} alt={`${wechat.name || '微信公众号'}的公众号二维码`} width={212} height={212} />
    <Typography.Text type="secondary">{wechat.guide || '微信扫码关注公众号'}</Typography.Text>
  </>
}

export function NotificationTrigger({ to }: { to: string }) {
  const navigate = useNavigate()
  const active = useMatch(to)
  return <Button type="text" className="notification-trigger" icon={<BellOutlined aria-hidden />} aria-label="通知中心" title="通知中心"
    aria-current={active ? 'page' : undefined} onClick={() => void navigate(to)} />
}

export function PageHeading({ title, action, subtitle }: { title: ReactNode; action?: ReactNode; subtitle?: ReactNode }) {
  return <header className="page-heading"><div><h1>{title}</h1>{subtitle && <div className="subtle">{subtitle}</div>}</div>{action}</header>
}

export function RequestError({ error, retry }: { error: unknown; retry?: () => void }) {
  const unavailable = error instanceof ApiError && error.code === 404
  return <Alert type="error" showIcon title={unavailable ? '无法访问此页面' : errorText(error)}
    action={retry && <Button size="small" onClick={retry}>重试</Button>} />
}

export function Loading() { return <div className="loading"><Spin /></div> }

export function AccountLabel({ account }: { account: WeChatAccount }) {
  return <div className="account-label"><strong>{account.nick_name || '微信账号'}</strong>
    <Typography.Text className="account-appid" copyable={{ text: account.appid }}>{account.appid}</Typography.Text>
  </div>
}

export function WeChatAccountHeading({ account }: { account: WeChatAccount }) {
  const name = account.nick_name || account.appid
  return <div className="wechat-account-heading">
    {account.head_img ? <img src={account.head_img} alt="" referrerPolicy="no-referrer" />
      : <span className="wechat-account-heading-avatar" aria-hidden>{Array.from(name)[0]}</span>}
    <div className="wechat-account-heading-text">
      <div className="wechat-account-heading-title"><h1 title={name}>{name}</h1><AccountStatus account={account} /></div>
      <div className="wechat-account-heading-id"><span>{wechatType(account)}</span><span aria-hidden>·</span>
        <Typography.Text title={account.appid} copyable={{ text: account.appid, tooltips: ['复制', '已复制'] }}>{account.appid}</Typography.Text>
      </div>
    </div>
  </div>
}

export function AccountStatus({ account }: { account: WeChatAccount }) {
  const authorized = account.auth_status === 1
  return <span className={authorized ? 'status-dot' : 'status-dot warning'}>{authorized ? '已授权' : '需重新授权'}</span>
}

export function PanelHeading({ title, action }: { title: string; action?: ReactNode }) {
  return <Space className="panel-heading"><h2>{title}</h2>{action}</Space>
}
