import { DownOutlined } from '@ant-design/icons'
import { useEffect, useId, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { authorizerPath, wechatType, type WeChatAccount } from './lib/model'

const accountTypes = ['公众号', '服务号', '小程序', '公众号类']
const visibleLimit = 3

export function AccountNavigation({ tid, accounts, appid }: { tid: string; accounts: WeChatAccount[]; appid?: string }) {
  return accountTypes.map(type => {
    const rows = accounts.filter(account => wechatType(account) === type)
    if (!rows.length) return null
    return <AccountTypeGroup key={type} tid={tid} type={type} accounts={rows} appid={appid} />
  })
}

function AccountAvatar({ src, name, authorized }: { src: string; name: string; authorized: boolean }) {
  const [failed, setFailed] = useState(false)
  return <span className="account-nav-avatar" aria-hidden>
    {src && !failed
      ? <img src={src} alt="" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
      : Array.from(name)[0]}
    <span className={authorized ? 'account-nav-dot' : 'account-nav-dot account-nav-dot-warning'} />
  </span>
}

function AccountTypeGroup({ tid, type, accounts, appid }: { tid: string; type: string; accounts: WeChatAccount[]; appid?: string }) {
  const id = useId()
  const [folded, setFolded] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const list = useRef<HTMLUListElement>(null)
  const focusAppId = useRef<string>(undefined)
  const selectedIndex = accounts.findIndex(account => account.appid === appid)
  const collapsed = selectedIndex >= visibleLimit
    ? [...accounts.slice(0, visibleLimit - 1), accounts[selectedIndex]]
    : accounts.slice(0, visibleLimit)
  const hidden = accounts.length - collapsed.length
  const visible = expanded ? accounts : collapsed

  useEffect(() => {
    if (!expanded || !focusAppId.current) return
    const links = Array.from(list.current?.querySelectorAll('a') ?? [])
    links.find(link => link.dataset.appid === focusAppId.current)?.focus()
    focusAppId.current = undefined
  }, [expanded])

  return <section className="account-nav-type" aria-labelledby={`${id}-type`}>
    <h3 className="account-nav-type-name" id={`${id}-type`}><button type="button" aria-controls={id}
      aria-expanded={!folded} onClick={() => setFolded(!folded)}><DownOutlined aria-hidden />{type}</button></h3>
    <ul hidden={folded} className="account-nav-list" id={id} ref={list}>
      {visible.map(row => {
        const name = row.nick_name || '微信账号'
        const authorized = row.auth_status === 1
        return <li key={row.appid}><Link className="account-nav-link" to={authorizerPath(tid, row.appid)}
          title={`${name} · ${row.appid}`} data-appid={row.appid} aria-current={row.appid === appid ? 'location' : undefined}
          aria-label={`${name} ${row.appid}，${authorized ? '已授权' : '需重新授权'}`}>
          <AccountAvatar key={row.head_img} src={row.head_img} name={name} authorized={authorized} />
          <span><span className="account-nav-name">{name}</span>
            {accounts.some(a => a !== row && a.nick_name === row.nick_name) && <span className="account-nav-appid">{row.appid}</span>}</span>
        </Link></li>
      })}
    </ul>
    {!folded && hidden > 0 && <button type="button" className="account-nav-more" aria-controls={id} aria-expanded={expanded}
      aria-label={expanded ? `收起${type}` : `查看更多${type}，还有 ${hidden} 个`}
      onClick={event => {
        if (!expanded && event.detail === 0) focusAppId.current = accounts.find(account => !collapsed.includes(account))?.appid
        setExpanded(!expanded)
      }}>
      {expanded ? '收起' : `查看更多（${hidden}）`}<DownOutlined aria-hidden />
    </button>}
  </section>
}
