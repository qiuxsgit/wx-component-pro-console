import { CloseOutlined, EllipsisOutlined, ExportOutlined, FileTextOutlined, HeartOutlined, LikeOutlined, MessageOutlined, ShareAltOutlined, WifiOutlined } from '@ant-design/icons'
import { Button, Empty, Modal, Tag, Typography } from 'antd'
import { useMemo, useState, type ReactNode } from 'react'
import type { ApiPath } from '../../lib/api'
import type { WeChatAccount } from '../../lib/model'
import { articleSummary, commentLabels, commentSetting, dateText, previewCover, safeExternalURL, statusLabels, type Article, type ContentItem, type PublishJob } from '../../lib/officialContent'
import { previewArticle } from '../../lib/articleCards'

export function CopyID({ value }: { value?: string }) {
  return value ? <Typography.Text className="oa-id" copyable={{ text: value, tooltips: ['复制', '已复制'] }} title={value}>{value}</Typography.Text> : <span className="subtle">微信未返回</span>
}

export function ExternalLink({ url, children }: { url?: string; children: ReactNode }) {
  const href = safeExternalURL(url)
  return href ? <a href={href} target="_blank" rel="noopener noreferrer">{children} <ExportOutlined aria-hidden /></a> : null
}

export function ArticleCard({ article, path, cover, index }: { article: Article; path: ApiPath; cover?: string; index?: number }) {
  const src = cover ?? previewCover(path, article)
  return <span className="oa-article-card">
    <span className="oa-article-thumb">{src ? <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <FileTextOutlined aria-hidden />}</span>
    <span className="oa-article-card-text"><strong>{index !== undefined && `${index + 1}. `}{article.title || '未命名文章'}</strong>
      {article.is_deleted ? <span className="subtle">已删除</span> : <>{article.author && <small>{article.author}</small>}
        {articleSummary(article) && <span>{articleSummary(article)}</span>}</>}
    </span>
  </span>
}

function EmptyPreview() {
  return <div className="oa-preview-empty">
    <svg aria-hidden="true" width="120" height="105" viewBox="0 0 120 105" fill="none">
      <circle cx="59" cy="51" r="46" fill="var(--ant-color-primary-bg)" />
      <rect x="39" y="15" width="51" height="67" rx="6" transform="rotate(10 39 15)" fill="var(--ant-blue-2)" />
      <rect x="31" y="20" width="51" height="66" rx="5" fill="white" stroke="var(--ant-blue-3)" strokeWidth="1.5" />
      <rect x="39" y="29" width="35" height="21" rx="2" fill="var(--ant-blue-1)" />
      <circle cx="65" cy="35" r="3" fill="var(--ant-blue-3)" />
      <path d="M39 46l10-10 10 10 5-5 10 9H39Z" fill="var(--ant-blue-3)" />
      <path d="M40 58h33m-33 8h27m-27 8h16" stroke="var(--ant-blue-2)" strokeWidth="3" strokeLinecap="round" />
      <path d="M66 81l3-10 23-23a3 3 0 0 1 4 0l3 3a3 3 0 0 1 0 4L76 78Z" fill="var(--ant-blue-5)" />
      <path d="M89 51l7 7M69 71l7 7" stroke="white" strokeWidth="2" />
    </svg>
    <strong>等待输入内容</strong>
    <span>在编辑区写作，这里同步显示</span>
  </div>
}

export function PreviewBody({ html }: { html: string }) {
  const [modal, holder] = Modal.useModal()
  return <>
    <div className="oa-rich-body" dangerouslySetInnerHTML={{ __html: html }} onClick={event => {
      if ((event.target as Element).closest('button.oa-embed')) {
        modal.info({ centered: true, title: '仅能在微信中跳转', okText: '知道了' })
      }
    }} />
    {holder}
  </>
}

export function ArticlePreview({ article, path, account, cover, showEmpty }: {
  article: Article; path: ApiPath; account: WeChatAccount; cover?: string; showEmpty?: boolean
}) {
  const images = article.image_info?.image_list ?? []
  const body = useMemo(() => previewArticle(article.content, path), [article.content, path])
  const { nick_name: accountName, head_img: accountImage } = account
  const empty = showEmpty && !article.title && !article.author && !body && !images.length && !cover && !article.content_source_url
  return <div className="oa-phone oa-wechat">
    <header aria-hidden="true">
      <div className="oa-ios-status"><span>9:41</span><i /><WifiOutlined /><b /></div>
      <div className="oa-wechat-nav"><CloseOutlined /><EllipsisOutlined /></div>
    </header>
    {empty ? <EmptyPreview /> : <article className="oa-phone-article">
      <h2>{article.title || '未命名文章'}</h2>
      {(article.author || accountName) && <p className="oa-phone-byline">{article.author && <span>{article.author}</span>}{accountName && <strong>{accountName}</strong>}</p>}
      {article.is_deleted ? <p className="subtle">该文章已被微信删除。</p> : <>
        {cover && <img className="oa-phone-cover" src={cover} alt="" referrerPolicy="no-referrer" />}
        {images.length > 0 && <div className="oa-phone-gallery">{images.map((item, index) => <img key={index} alt={`第 ${index + 1} 张图片`} loading="lazy"
          src={previewCover(path, { thumb_media_id: item.image_media_id })} />)}</div>}
        {body ? <PreviewBody html={body} /> : !images.length && <p className="subtle">暂无正文</p>}
        <ExternalLink url={article.content_source_url}>阅读原文</ExternalLink>
      </>}
    </article>}
    <footer aria-hidden="true">
      {accountImage ? <img src={accountImage} referrerPolicy="no-referrer" alt="" /> : <b>{accountName.slice(0, 1)}</b>}
      <strong>{accountName}</strong>
      <span><LikeOutlined />赞</span><span><ShareAltOutlined />分享</span><span><HeartOutlined />推荐</span>
      {!!article.need_open_comment && <span><MessageOutlined />留言</span>}
    </footer>
  </div>
}

export function PublishStatus({ job }: { job: PublishJob }) {
  const color = job.status === 'succeeded' ? 'success' :
    job.status === 'unknown' ? 'warning' : job.status === 'blocked' || job.status === 'failed' ? 'error' :
    job.status === 'processing' || job.status === 'submitting' ? 'processing' : 'default'
  return <Tag color={color}>{statusLabels[job.status]}{job.resolved_at && ' · 已解除'}</Tag>
}

function Fields({ entries }: { entries: [string, ReactNode][] }) {
  return <dl className="oa-fields">{entries.filter(([, value]) => value !== undefined && value !== null && value !== false).map(([label, value]) =>
    <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
}

export function ArticleDetail({ path, kind, item, job, onClose, actions, account }: {
  path: ApiPath; kind: '历史图文' | '草稿' | '微信已发布' | '发布详情'
  item: ContentItem; job?: PublishJob; onClose: () => void; actions?: ReactNode; account: WeChatAccount
}) {
  const [index, setIndex] = useState(0)
  const articles = item.articles ?? []
  const article = articles[index]
  const showCover = kind === '草稿' ? undefined : article?.show_cover_pic
  const articleURL = article?.article_url || (kind === '历史图文' || kind === '微信已发布' ? article?.url : undefined)
  return <Modal title={kind === '发布详情' ? kind : `${kind}详情`} centered open width={900} onCancel={onClose}
    classNames={{ body: article ? 'oa-detail-columns' : undefined }}
    footer={<>{actions}<Button onClick={onClose}>关闭</Button></>} className="oa-detail-modal">
    <section className="oa-detail-meta" aria-label="图文组信息">
      <Fields entries={[
        ['发布任务 ID', job && <CopyID value={job.publish_id} />],
        ['图文 ID', (job || item.article_id) && <CopyID value={item.article_id} />],
        ['整组素材 ID', (job || item.media_id) && <CopyID value={item.media_id} />],
        ['消息数据 ID', job && <CopyID value={job.msg_data_id} />],
        ['篇数', `${articles.length} 篇`],
        ['更新时间', item.update_time ? dateText(item.update_time) : undefined],
        ['提交时间', job && dateText(job.submitted_at)],
        ['结果确认时间', job?.result_confirmed_at && dateText(job.result_confirmed_at)],
        ['发布状态', job && <PublishStatus job={job} />],
        ['微信状态码', job?.wechat_status],
        ['提交错误码', job?.submit_code ?? (job?.publish_id ? 0 : undefined)],
        ['提交说明', job?.submit_message],
        ['失败原因', job?.failure_reason],
        ['失败篇目', job?.fail_idx?.length ? job.fail_idx.map(number => `第 ${number} 篇`).join('、') : undefined],
        ['解除时间', job?.resolved_at && dateText(job.resolved_at)],
      ]} />
    </section>
    {article ? <>
      <section className="oa-detail-side" aria-label="本组文章">
        <div className="oa-detail-articles">{articles.map((entry, i) => <button type="button" key={i} className="oa-article-select"
          aria-pressed={index === i} onClick={() => setIndex(i)}>
          <ArticleCard article={entry} path={path} index={i} />
        </button>)}</div>
        <Fields entries={[
          ['篇序', article.idx ?? index + 1],
          ['单篇 Media ID', <CopyID value={article.media_id} />],
          ['封面 Media ID', <CopyID value={article.thumb_media_id} />],
          ['作者', article.author],
          ['摘要', article.digest],
          ['文章类型', article.article_type === 'newspic' ? '图片消息' : article.article_type === 'news' ? '图文' : article.article_type],
          ['正文显示封面', showCover === undefined ? undefined : showCover ? '显示' : '隐藏'],
          ['图片数量', article.image_info?.image_list?.length],
          ['横版裁剪坐标', article.pic_crop_235_1],
          ['方形裁剪坐标', article.pic_crop_1_1],
          ...((article.cover_info?.crop_percent_list ?? []).map(crop =>
            [`${crop.ratio.replace('_', '∶')} 裁剪坐标`, [crop.x1, crop.y1, crop.x2, crop.y2].join(' · ')] as [string, ReactNode])),
          ['留言设置', article.need_open_comment === undefined ? undefined : commentLabels[commentSetting(article)]],
          ['微信文章', safeExternalURL(articleURL) && <ExternalLink url={articleURL}>打开微信文章</ExternalLink>],
          ['临时预览', kind === '草稿' && safeExternalURL(article.url) && <ExternalLink url={article.url}>打开微信临时预览</ExternalLink>],
          ['阅读原文', safeExternalURL(article.content_source_url) && <ExternalLink url={article.content_source_url}>打开原文</ExternalLink>],
        ]} />
      </section>
      <section key={index} className="oa-detail-preview" aria-label="手机预览">
        <ArticlePreview article={article} path={path} account={account} cover={showCover === 1 ? previewCover(path, article) : undefined} />
      </section>
    </> : <Empty description="微信未返回文章" />}
  </Modal>
}
