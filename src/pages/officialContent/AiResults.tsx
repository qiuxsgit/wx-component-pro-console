import { Alert, Button, Segmented, Space, Tabs, Tag } from 'antd'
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

function AiComparison({ draft, preview, apply, locked, compose }: {
  draft: Node; preview: (html?: string) => ReactNode; apply: () => void; locked: boolean; compose: boolean
}) {
  const [comparison, setComparison] = useState<'original' | 'formatted'>('formatted')
  return <>
    <Space wrap size={5} className="oa-ai-comparison">
      <Segmented size="small" aria-label="排版预览" value={comparison} onChange={setComparison} options={[
        { label: '原稿', value: 'original' }, { label: compose ? '通用图文' : '排版后', value: 'formatted' },
      ]} />
      <Button size="small" type="primary" disabled={locked} onClick={apply}>应用排版</Button>
    </Space>
    {preview(comparison === 'formatted' ? markup(draft) : undefined)}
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

export function AiResults({ ai, editor, locked, caretThinking, caretPopupVisible, title, tab, onTabChange, onStop, preview, locateTitle }: {
  ai: AiEditing; editor: Editor | null; locked: boolean; caretThinking: boolean; caretPopupVisible: boolean; title: string; tab?: string
  onTabChange: (key: string) => void; preview: (html?: string) => ReactNode
  onStop: () => void
  locateTitle: (from: number, to: number) => void
}) {
  const state = ai.state
  const activeTab = tab ?? (state?.paragraphs || state?.request.operation === 'review' || state?.review ? 'results' : 'preview')
  const running = state?.status === 'running'
  const thinkingTab = state?.stage === 'format' ? 'preview' : 'results'
  const label = state && (state.request.selection ? '改稿' : aiStageLabel[state.stage])
  const panelThinking = running && !caretThinking && activeTab === thinkingTab ? state.thinking : undefined
  const placement = state?.request.selection ? 'rewrite' : state?.stage
  const thinkingPanel = panelThinking && label && <div className={`oa-ai-thinking-slot oa-ai-thinking-slot-${placement}`}>
    <AiThinking line={panelThinking} label={label} stop={onStop} />
  </div>
  const error = state?.status === 'error' || state?.status === 'stale'
  return <>
    <div className="oa-ai-status" aria-live="polite">
      {running && !caretPopupVisible && !panelThinking && <Space wrap><span>正在{label}…</span><Button size="small" onClick={onStop}>停止</Button></Space>}
      {error && <Alert type={state.status === 'error' ? 'error' : 'warning'} showIcon
        title={state.status === 'stale' && !ai.retryAvailable && state.request.selection ? '原选区已变化，请重新选中内容后发起。' : state.message}
        action={ai.retryAvailable && <Button size="small" disabled={locked} onClick={() => ai.retry(title)}>重试</Button>} />}
      {!running && !error && state?.message && <p className="subtle">{state.message}</p>}
    </div>
    <Tabs size="small" activeKey={activeTab} onChange={onTabChange} items={[
      { key: 'preview', label: '实时预览', children: <>
        {thinkingTab === 'preview' && thinkingPanel}
        {state?.layout && state.status === 'done'
          ? <AiComparison draft={state.layout.draft} preview={preview} apply={ai.applyLayout} locked={locked} compose={state.request.operation === 'compose'} /> : preview()}
      </> },
      { key: 'results', label: 'AI 结果', children: <>
        {thinkingTab === 'results' && thinkingPanel}
        {!state?.paragraphs && !state?.review && !state?.compose && !running && <p className="subtle">暂无 AI 结果</p>}
        {state?.compose && <article className="oa-ai-result-card">
          <h3>成稿建议</h3>
          {state.compose.title && <p>标题 · {state.compose.title}</p>}
          {state.compose.digest && <p>摘要 · {state.compose.digest}</p>}
          {state.compose.image_hint && <p>配图 · {state.compose.image_hint}</p>}
        </article>}
        {state?.paragraphs && <article className="oa-ai-result-card">
          <h3>候选文案</h3>{state.paragraphs.map((paragraph, index) => <p key={index}>{paragraph}</p>)}
          {state.status === 'done' && <Space wrap size={5}>
            <Button size="small" disabled={locked} onClick={() => ai.applyCandidate('below')}>插入下方</Button>
            <Button size="small" type="primary" disabled={locked} onClick={() => ai.applyCandidate('replace')}>替换高亮原文</Button>
            <Button size="small" type="link" onClick={ai.reset}>丢弃</Button>
          </Space>}
        </article>}
        {state?.review && <AiReviewList state={state} ai={ai} title={title} editor={editor} locateTitle={locateTitle}
          disabled={locked || state.status !== 'done'} />}
      </> },
    ]} />
  </>
}
