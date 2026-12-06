import { describe, expect, it } from 'vitest'
import { contentPath, draftEditorPath, previewCover, safeExternalURL, statusLabels } from './officialContent'

describe('official account content', () => {
  const path = contentPath('14', 'wxexample')
  it('keeps draft and cover IDs opaque', () => {
    expect(draftEditorPath(path, 'x+/?')).toBe('/tenants/14/authorizers/wxexample/content/editor?media_id=x%2B%2F%3F')
    expect(previewCover(path, { thumb_media_id: 'x+/?' })).toBe('/api/v1/tenants/14/authorizers/wxexample/content/materials/file?type=image&media_id=x%2B%2F%3F')
  })

  it('allows safe links and distinguishes a pending verification from a failed publication', () => {
    expect(safeExternalURL('javascript:alert(1)')).toBeUndefined()
    expect(safeExternalURL('https://mp.weixin.qq.com/s/example')).toBe('https://mp.weixin.qq.com/s/example')
    expect(statusLabels.unknown).toBe('待核对')
    expect(statusLabels.failed).toBe('发布失败')
  })
})
