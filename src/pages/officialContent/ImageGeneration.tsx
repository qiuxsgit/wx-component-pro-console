import { Alert, Button, Input, Modal, Space, Spin } from 'antd'
import { useState } from 'react'
import { errorText, type ApiPath } from '../../lib/api'
import { contentQuery, draftAssetURL } from '../../lib/officialContent'
import { useRequest } from '../../lib/useRequest'
import { imageCost, reusableImageJobs, type ImageJob, type ImagePurpose } from './imageJob'

export function ImageGeneration({ path, draftID, articleID, purpose, hint, onAdopt, onGenerate, onClose }: {
  path: ApiPath; draftID?: string; articleID?: string; purpose: ImagePurpose; hint?: string
  onAdopt: (id: string) => void; onGenerate: (prompt: string) => void; onClose: () => void
}) {
  const [prompt, setPrompt] = useState(hint ?? '')
  const [selected, setSelected] = useState<string>()
  const saved = draftID && articleID
  const listPath = saved ? contentQuery(`${path}/image-jobs`, { draft_id: draftID, article_id: articleID }) : null
  const [list, retryList] = useRequest<{ items: ImageJob[] }>(listPath)
  const history = reusableImageJobs(list.status === 'success' ? list.data.items : [], purpose)
  const cover = purpose === 'cover'
  const current = history.find(item => item.id === selected) ?? (cover ? undefined : history[0])
  const invalid = new TextEncoder().encode(prompt.trim()).length > 2400
  return <Modal open centered title={cover ? 'AI 生成封面' : '历史配图'} onCancel={onClose} footer={<Space>
    <Button onClick={onClose}>取消</Button>
    {current && <Button type="primary" onClick={() => onAdopt(current.asset_id)}>{cover ? '设为封面' : '插入配图'}</Button>}
    {cover && !current && <Button type="primary" autoInsertSpace={false} disabled={!prompt.trim() || invalid}
      onClick={() => onGenerate(prompt.trim())}>{saved ? '生成' : '保存并生成'}</Button>}
  </Space>}>
    <div className="oa-form">
      {cover && !current && <>
        <label>图片提示词<Input.TextArea autoFocus rows={4} status={invalid ? 'error' : undefined} value={prompt}
          placeholder="描述封面的主题、风格和色调" onChange={event => setPrompt(event.target.value)} /></label>
        {invalid ? <div className="oa-inline-error">图片描述不能超过 2400 字节</div> :
          <small className="subtle">生成后自动设为封面，可在封面上重新裁剪。</small>}
      </>}
      {saved && list.status === 'loading' && <Spin size="small" />}
      {list.status === 'error' && <Alert type="error" showIcon title={errorText(list.error)}
        action={<Button size="small" onClick={retryList}>重试</Button>} />}
      {!cover && !current && list.status === 'success' && <span className="subtle">暂无已生成的配图。可在正文中使用「快速配图」。</span>}
      {current && <>
        <img className="oa-generated-image" src={draftAssetURL(path, current.asset_id)} alt={cover ? '历史封面' : '历史配图'} />
        <div className="oa-image-quote"><span>{imageCost(current)}</span>
          {cover && <Button type="link" size="small" onClick={() => setSelected(undefined)}>返回生成</Button>}</div>
      </>}
      {history.length > 0 && <div className="oa-image-history">
        <span>历史{cover ? '封面' : '配图'}</span>
        <Space wrap size={6}>{history.map((image, index) => <Button key={image.id} aria-label={`查看历史图片 ${index + 1}`}
          aria-pressed={current?.id === image.id} onClick={() => setSelected(image.id)}>
          <img src={draftAssetURL(path, image.asset_id)} alt="" loading="lazy" />
        </Button>)}</Space>
      </div>}
    </div>
  </Modal>
}
