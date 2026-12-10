import { LoadingOutlined } from '@ant-design/icons'
import { Button } from 'antd'
import type { ThinkingLine } from './thinkingLine'

export function AiThinking({ line, label, stop }: { line: ThinkingLine; label: string; stop: () => void }) {
  return <div className="oa-ai-thinking">
    <div className="oa-ai-thinking-header">
      <LoadingOutlined spin aria-hidden />
      <span role="status"><strong>正在思考</strong><small> · {label}</small></span>
      <Button type="text" size="small" onClick={stop}>停止</Button>
    </div>
    <div className="oa-ai-thinking-window" aria-hidden="true">
      <div className="oa-ai-thinking-line" key={line.revision}>{line.text || '等待模型返回…'}</div>
    </div>
  </div>
}
