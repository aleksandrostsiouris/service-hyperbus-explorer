import { create } from 'zustand'
import { DesignFileSchema, emptyTopology, serializeDesign, type ElementKind, type Positions, type Topology } from '@shared/topology/model'

const KEY = 'bus-explorer.design'
const HISTORY = 100
/** edits to the same field within this window undo as one step */
const COALESCE_MS = 800

export type Selection = { kind: ElementKind; id: string } | null

interface Snapshot {
  topology: Topology
  layout: Positions
}

interface DesignerState extends Snapshot {
  past: Snapshot[]
  future: Snapshot[]
  selection: Selection
  dirty: boolean
  /** bumped when the whole canvas should be framed again */
  epoch: number
  refit: () => void
  lastEdit: { key: string; at: number } | null

  select: (s: Selection) => void
  /** apply an edit to a copy of the model; `key` groups keystrokes into one undo step */
  change: (edit: (draft: Topology, layout: Positions) => void, key?: string) => void
  /** node dragging: moves without adding history (call checkpoint when the drag starts) */
  move: (id: string, position: { x: number; y: number }) => void
  checkpoint: () => void
  undo: () => void
  redo: () => void
  load: (snapshot: Snapshot) => void
  saved: () => void
}

const restore = (): Snapshot => {
  try {
    const parsed = DesignFileSchema.safeParse(JSON.parse(localStorage.getItem(KEY) ?? 'null'))
    if (parsed.success) return { topology: parsed.data.topology, layout: parsed.data.layout }
  } catch {
    // fall through to an empty design
  }
  return { topology: emptyTopology(), layout: {} }
}

export const useDesigner = create<DesignerState>((set, get) => ({
  ...restore(),
  past: [],
  future: [],
  selection: null,
  dirty: false,
  epoch: 0,
  lastEdit: null,

  refit: () => set((s) => ({ epoch: s.epoch + 1 })),
  select: (selection) => set({ selection }),
  change: (edit, key) => {
    const { topology, layout, past, lastEdit } = get()
    const next = { topology: structuredClone(topology), layout: structuredClone(layout) }
    edit(next.topology, next.layout)
    const now = Date.now()
    const merge = !!key && lastEdit?.key === key && now - lastEdit.at < COALESCE_MS
    set({
      ...next,
      past: merge ? past : [...past.slice(1 - HISTORY), { topology, layout }],
      future: [],
      dirty: true,
      lastEdit: key ? { key, at: now } : null
    })
  },
  move: (id, position) => set((s) => ({ layout: { ...s.layout, [id]: position }, dirty: true })),
  checkpoint: () =>
    set((s) => ({ past: [...s.past.slice(1 - HISTORY), { topology: s.topology, layout: s.layout }], future: [], lastEdit: null })),
  undo: () => {
    const { past, future, topology, layout } = get()
    const previous = past.at(-1)
    if (previous) set({ ...previous, past: past.slice(0, -1), future: [{ topology, layout }, ...future], dirty: true, lastEdit: null })
  },
  redo: () => {
    const { past, future, topology, layout } = get()
    const [next, ...rest] = future
    if (next) set({ ...next, past: [...past, { topology, layout }], future: rest, dirty: true, lastEdit: null })
  },
  load: (snapshot) =>
    set((s) => ({ ...snapshot, past: [], future: [], selection: null, dirty: false, lastEdit: null, epoch: s.epoch + 1 })),
  saved: () => set({ dirty: false })
}))

// keep the design across restarts, so the send pane can use its message schemas
useDesigner.subscribe((s, previous) => {
  if (s.topology !== previous.topology || s.layout !== previous.layout) {
    localStorage.setItem(KEY, serializeDesign(s.topology, s.layout))
  }
})
