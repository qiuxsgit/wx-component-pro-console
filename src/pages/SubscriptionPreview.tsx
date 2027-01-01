import { Avatar } from 'antd'

type PreviewProps = {
  title: string
  sender: string
  rows: { label: string; value: string }[]
  action: string
  avatar: string
}

export function SubscriptionPreview({ title, sender, rows, action, avatar }: PreviewProps) {
  return <div className="wx-phone" aria-label="手机微信预览">
    <div className="wx-status" aria-hidden="true">9:41
      <svg width="59" height="13" viewBox="0 0 60 13" fill="currentColor">
        <path d="M0 11V8h3v3zm4 0V6h3v5zm4 0V4h3v7zm4 0V2h3v9zM18 4Q26 -3 34 4l-2 2Q26 1 20 6zm3 3Q26 2 31 7l-2 2Q26 6 23 9zm3 3q2-2 4 0l-2 2z" />
        <rect x="37" y="2" width="20" height="9" rx="2" stroke="currentColor" fill="none" />
        <rect x="38.5" y="3.5" width="16.5" height="6" rx="1" />
        <path d="M58 5h1v3h-1z" />
      </svg>
    </div>
    <div className="wx-navbar"><i /><span>服务通知</span><b aria-hidden="true">···</b></div>
    <div className="wx-chat">
      <div className="wx-time" aria-hidden="true">09:41</div>
      <div className="wx-notice">
        <div className="wx-sender"><Avatar size={23} src={avatar || undefined}>{sender.slice(0, 1)}</Avatar><span>{sender}</span><b aria-hidden="true">•••</b></div>
        <div className="wx-message">
          <strong>{title}</strong>
          <div aria-live="polite">
            {rows.length ? rows.map(({ label, value }, index) => <div className="wx-field" key={index}>
              <span>{label}</span><div>{value || '—'}</div>
            </div>) : <div className="wx-time">未选择关键词</div>}
          </div>
        </div>
        {action && <div className="wx-action">{action}<i /></div>}
      </div>
    </div>
  </div>
}
