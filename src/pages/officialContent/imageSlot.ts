import { Plugin, PluginKey, type EditorState } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'

// Decorations move with edits but never become part of the saved or copied article.
export const imageSlots = new PluginKey<DecorationSet>('oaImageSlots')

export function imageSlotPlugin() {
  return new Plugin({
    key: imageSlots,
    state: {
      init: () => DecorationSet.empty,
      apply(tr, previous) {
        const change = tr.getMeta(imageSlots)
        let slots = previous.map(tr.mapping, tr.doc)
        if (!change) return slots
        slots = slots.remove(slots.find(undefined, undefined, spec => spec.id === change.id))
        if (!change.host) return slots
        return slots.add(tr.doc, [Decoration.widget(change.position, change.host, {
          id: change.id, side: -1, stopEvent: () => true, ignoreSelection: true,
        })])
      },
    },
    props: { decorations: state => imageSlots.getState(state) },
  })
}

export function slotPosition(state: EditorState, id: string) {
  const slot = imageSlots.getState(state)?.find(undefined, undefined, spec => spec.id === id)[0]
  if (slot && state.doc.resolve(slot.from).depth === 0) return slot.from
}
