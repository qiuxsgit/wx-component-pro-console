import { EditorState } from '@tiptap/pm/state'
import { getSchema } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { expect, it } from 'vitest'
import { imageSlotPlugin, imageSlots, slotPosition } from './imageSlot'

const schema = getSchema([StarterKit])
const paragraph = (text: string) => schema.node('paragraph', {}, [schema.text(text)])
function article() {
  const doc = schema.node('doc', {}, [paragraph('第一段'), paragraph('第二段')])
  let state = EditorState.create({ doc, plugins: [imageSlotPlugin()] })
  for (const [id, position] of [['first', 5], ['second', 10]]) {
    state = state.apply(state.tr.setMeta(imageSlots, { id, position, host: {} }))
  }
  return state
}

it('keeps separate image positions across typing, inserting paragraphs and dismissing one', () => {
  let state = article()
  expect(state.doc.childCount).toBe(2)
  expect(state.doc.textContent).toBe('第一段第二段')
  state = state.apply(state.tr.insertText('改过的', 2))
  expect(slotPosition(state, 'first')).toBe(8)
  state = state.apply(state.tr.insert(8, paragraph('新段')))
  expect(slotPosition(state, 'first')).toBe(8)
  expect(slotPosition(state, 'second')).toBe(17)
  state = state.apply(state.tr.setMeta(imageSlots, { id: 'first' }))
  expect(slotPosition(state, 'first')).toBeUndefined()
  expect(slotPosition(state, 'second')).toBe(17)
})

it('does not move an orphaned image onto the next paragraph or another document', () => {
  const state = article()
  const changed = state.apply(state.tr.delete(0, 5))
  expect(slotPosition(changed, 'first')).toBeUndefined()
  expect(slotPosition(changed, 'second')).toBe(5)
  expect(slotPosition(EditorState.create({schema}), 'second')).toBeUndefined()
})
