import { FullscreenOutlined } from '@ant-design/icons'
import { Alert, Button, Modal, Segmented, Space, Tag } from 'antd'
import { useState, type ReactNode } from 'react'
import { DOMSerializer, type Node } from '@tiptap/pm/model'
import type { Editor } from '@tiptap/react'
import { AiThinking } from './AiThinking'
import { checkedIssueRange } from './aiReview'
import { aiStageLabel } from './thinkingLine'
import type { AiEditing, AiEditingState } from './useAiEditing'

const issueLabel = { typo: '错别字', expression: '表达', consistency: '一致性', verify: '待核实' }

function markup(doc: Node) {
  const element = document.createElement('div')
  element.append(DOMSerializer.fromSchema(doc.type.schema).serializeFragment(doc.content))
  return element.innerHTML
}

export function AiComparison({ draft, preview, enlarge, apply, cancel, locked }: {
  draft: Node; enlarge: (html?: string) => void; preview: (html?: string) => ReactNode; apply: () => void; cancel: () => void; locked: boolean
}) {
  const [comparison, setComparison] = useState<'original' | 'formatted'>('formatted')
  const html = comparison === 'formatted' ? markup(draft) : undefined
  return <>
    <Space wrap size={5} className="oa-ai-comparison">
      <Segmented size="small" aria-label="排版预览" value={comparison} onChange={setComparison} options={[
        { label: '原稿', value: 'original' }, { label: '排版后', value: 'formatted' },
      ]} />
      <Button size="small" type="primary" disabled={locked} onClick={apply}>应用排版</Button>
      <Button size="small" onClick={cancel}>取消</Button>
      <Button type="text" size="small" aria-label="放大" icon={<FullscreenOutlined aria-hidden />} onClick={() => enlarge(html)} />
    </Space>
    <div className="oa-preview-screen">{preview(html)}</div>
  </>
}

function AiReviewList({ state, ai, editor, title, locateTitle, disabled }: {
  state: AiEditingState; ai: AiEditing; editor: Editor | null; title: string
  locateTitle: (from: number, to: number) => void; disabled: boolean
}) {
  const review = state.review
  if (!review) return null
  const pending = review.filter(row => !row.handled)
  if (!pending.length) return <p className="subtle">{review.length ? '建议已处理' : '未发现需要修改的问题'}</p>
  return <div className="oa-ai-result-list">{pending.map(item => {
    const { issue } = item
    const titleStart = issue.field === 'title' ? title.indexOf(issue.quote) : -1
    const uniqueTitle = titleStart >= 0 && title.indexOf(issue.quote, titleStart + 1) < 0
    const location = editor && checkedIssueRange(editor.state.doc, issue, item.range)
    const linked = !!(location && editor?.state.doc.rangeHasMark(location.from, location.to, editor.schema.marks.link))
    const verify = issue.kind === 'verify'
    const editable = !verify && issue.field === 'body' && !!issue.replacement && !linked
    return <article className="oa-ai-result-card" key={item.id}>
      <Tag color={verify ? 'warning' : undefined}>{issueLabel[issue.kind]}</Tag>
      {issue.field === 'title' && <span className="subtle">标题</span>}
      <blockquote>{issue.quote}</blockquote><p>{issue.reason}</p>
      {editable && <p>建议改为「{issue.replacement}」</p>}
      {linked && <p className="subtle">原句含链接，可定位后手动修改。</p>}
      {!location && !uniqueTitle && <p className="subtle">无法唯一定位原句，请核对正文。</p>}
      <Space wrap size={4}>
        <Button type="link" size="small" disabled={disabled || !location && !uniqueTitle}
          onClick={() => uniqueTitle ? locateTitle(titleStart, titleStart + issue.quote.length) : ai.locate(item)}>定位</Button>
        {editable && <Button size="small" disabled={disabled || !location} onClick={() => ai.handleIssue(item, 'applied')}>采纳</Button>}
        {verify && <Button size="small" disabled={disabled} onClick={() => ai.handleIssue(item, 'verified')}>标为已核实</Button>}
        {!verify && <Button type="link" size="small" disabled={disabled} onClick={() => ai.handleIssue(item, 'ignored')}>忽略</Button>}
      </Space>
    </article>
  })}</div>
}

export function RewriteModal({ ai, locked }: { ai: AiEditing; locked: boolean }) {
  const state = ai.state
  if (!state?.paragraphs?.length || state.status === 'running') return null
  return <Modal open centered getContainer={false} rootClassName="oa-rewrite-modal" width="calc(100% - 20px)" title="确认改稿"
    onCancel={ai.dismiss} footer={[
      <Button key="cancel" size="small" onClick={ai.dismiss}>取消</Button>,
      <Button key="below" size="small" disabled={locked} onClick={() => ai.applyCandidate('below')}>插入下方</Button>,
      <Button key="replace" size="small" type="primary" disabled={locked} onClick={() => ai.applyCandidate('replace')}>确认替换</Button>,
    ]}>
    <div className="oa-rewrite-diff">
      <h3>原文</h3><p>{state.request.selection}</p>
      <h3>改稿建议</h3>
      {state.paragraphs.map((paragraph, index) => <p key={index}>{paragraph}</p>)}
    </div>
  </Modal>
}

export function ChatOutput({ text }: { text: string }) {
  return <details><summary>查看生成内容</summary><div className="oa-chat-output">{text}</div></details>
}

export function AiResults({ ai, editor, locked, caretPopupVisible, title, locateTitle, onRetry }: {
  ai: AiEditing; editor: Editor | null; locked: boolean; caretPopupVisible: boolean; title: string; onRetry?: () => void
  locateTitle: (from: number, to: number) => void
}) {
  const state = ai.state
  if (state?.external) return null
  const running = state?.status === 'running'
  const error = state?.status === 'error' || state?.status === 'stale'
  return <>
    {running && state.output && <div className="oa-chat-output">{state.output}</div>}
    {running && (state.request.operation !== 'continue' || !caretPopupVisible) && <div className={state.request.selection ? 'oa-ai-thinking-slot oa-ai-thinking-slot-rewrite' : 'oa-ai-thinking-slot'}>
      <AiThinking line={state.thinking} label={state.illustrating ? '制作配图与封面' : state.request.selection ? '改稿' : aiStageLabel[state.stage]} credit={state.credit} />
    </div>}
    {!running && state?.output && <ChatOutput text={state.output} />}
    <div className="oa-ai-status" aria-live="polite">
      {error && <Alert type={state.status === 'error' ? 'error' : 'warning'} showIcon
        title={state.status === 'stale' && !ai.retryAvailable && state.request.selection ? '原选区已变化，请重新选中内容后发起。' : state.message}
        action={ai.retryAvailable && <Button size="small" disabled={locked} onClick={onRetry ?? (() => ai.retry(title))}>重试</Button>} />}
      {state?.warning && <Alert type="warning" showIcon title={state.warning} />}
      {!running && !error && state?.message && <p className="subtle">{state.message}</p>}
    </div>
    {state?.status === 'done' && state.layout && <p>排版已完成，请在右侧对照原稿。</p>}
    {state?.review?.length && !error ? <AiReviewList state={state} ai={ai} title={title} editor={editor} locateTitle={locateTitle}
      disabled={locked || state.status !== 'done'} /> : null}
  </>
}
