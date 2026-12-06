import { expect, it } from 'vitest'
import { editFields, stageArticle, targetDraftSave, type DraftEntry } from './draftEditing'

const saved: DraftEntry[] = [{ article: { title: '第一篇', content: '<p>正文</p>' } }, { article: { title: '第二篇' } }]

it('keeps the saved source intact when staging an explicit edit', () => {
  const staged = stageArticle(saved, 0, { article: { ...saved[0].article, title: '暂存' } })
  expect(saved.map(entry => entry.article.title)).toEqual(['第一篇', '第二篇'])
  expect(staged.map(entry => entry.article.title)).toEqual(['暂存', '第二篇'])
})

it('uses a single-article patch for existing groups and creates a new group after an append', () => {
  expect(targetDraftSave('opaque-id', 2, 2)).toBe('update')
  expect(targetDraftSave('opaque-id', 2, 3)).toBe('copy')
  expect(targetDraftSave(undefined, 0, 2)).toBe('create')
})

it('preserves unchanged original markup and reuses a staged cover ID', () => {
  const previous = { title: '旧标题', content: '<section>正文</section>', thumb_media_id: 'old' }
  const next = { ...previous, title: '新标题', thumb_media_id: 'uploaded' }
  expect(editFields(next, previous)).toEqual({ title: '新标题', thumb_media_id: 'uploaded' })
})
