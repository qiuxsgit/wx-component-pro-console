import { LoadingOutlined } from '@ant-design/icons'
import { Button } from 'antd'
import type { AICreditProgress } from '../../lib/officialAi'
import { formatCredits } from '../../lib/workspaceCredits'
import type { ThinkingLine } from './thinkingLine'

export function AiThinking({ line, label, credit, stop }: { line?: ThinkingLine; label: string; credit?: AICreditProgress; stop?: () => void }) {
  const caption = credit?.enabled === false ? '本次不扣点' : credit?.points == null ? '正在计算预计消耗…' : `本次预计消耗 ${formatCredits(credit.points)} 点`
  return <div className="oa-ai-thinking">
    <div className="oa-ai-thinking-header">
      <LoadingOutlined spin aria-hidden />
      <span role="status">{line ? <><strong>正在思考</strong><small> · {label}</small></> : <strong>正在{label}</strong>}</span>
      {stop && <Button type="text" size="small" autoInsertSpace={false} onClick={stop}>停止</Button>}
    </div>
    {line && <div className="oa-ai-thinking-window" aria-hidden="true">
      <div className="oa-ai-thinking-line" key={line.revision}>{line.text || '等待模型返回…'}</div>
    </div>}
    {credit && <p className="oa-ai-thinking-credit" role="status">{caption}</p>}
  </div>
}
