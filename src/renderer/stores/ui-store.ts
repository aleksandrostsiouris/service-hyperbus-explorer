import { toast as showToast } from 'sonner'
import { create } from 'zustand'
import type { MessageDto, ReceiveMode, SendDraft, SubQueue } from '@renderer/lib/types'
import { call } from '@renderer/lib/api'
import type { Theme } from '@shared/ipc'

export interface Tab {
  entityId: string
  subQueue: SubQueue
}

const CONNECTION_KEY = 'bus-explorer.connectionId'
const THEME_KEY = 'bus-explorer.theme'
const GLASS_KEY = 'bus-explorer.reduceTransparency'

const storedTheme = (): Theme => {
  const v = localStorage.getItem(THEME_KEY)
  if (v === 'light' || v === 'dark') return v
  // first launch (or a legacy 'system' value): start from the OS preference, then it is an explicit choice
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

/** Messages received by the user. With peek-lock they are held by main until settled. */
export interface ReceiveView {
  sessionId: string | null
  mode: ReceiveMode
  entityId: string
  subQueue: SubQueue
  messages: MessageDto[]
}

interface UiState {
  theme: Theme
  reduceTransparency: boolean
  connectionId: string | null
  connectOpen: boolean
  tabs: Tab[]
  activeTab: number
  receiveMode: boolean
  detailOpen: boolean
  paletteOpen: boolean
  view: 'explorer' | 'designer'
  graphOpen: boolean
  /** the current entity was opened from the topology graph, so "back" returns there */
  backToGraph: boolean
  /** entity the graph is narrowed to; empty for the whole namespace */
  graphScope: string
  sendOpen: boolean
  selectedSeq: string | null
  receive: ReceiveView | null
  sendDraft: SendDraft | null

  setTheme: (t: Theme) => void
  toggleTransparency: () => void
  setConnection: (id: string | null) => void
  setConnectOpen: (open: boolean) => void
  openEntity: (entityId: string) => void
  closeTab: (index: number) => void
  setActiveTab: (index: number) => void
  setSubQueue: (sub: SubQueue) => void
  setReceiveMode: (on: boolean) => void
  setDetailOpen: (open: boolean) => void
  setPaletteOpen: (open: boolean) => void
  setView: (view: 'explorer' | 'designer') => void
  setGraphOpen: (open: boolean) => void
  setGraphScope: (entityId: string) => void
  setSendOpen: (open: boolean) => void
  cloneToSend: (draft: SendDraft) => void
  selectMessage: (seq: string | null) => void
  startReceive: (view: ReceiveView) => void
  removeReceived: (sequenceNumbers: string[]) => void
  updateLocks: (lockedUntil: string | null) => void
  releaseReceive: () => void
  notify: (msg: string) => void
}

export const useUi = create<UiState>((set, get) => ({
  theme: storedTheme(),
  reduceTransparency: localStorage.getItem(GLASS_KEY) === '1',
  connectionId: localStorage.getItem(CONNECTION_KEY),
  connectOpen: false,
  tabs: [],
  activeTab: 0,
  receiveMode: false,
  detailOpen: false,
  paletteOpen: false,
  view: 'explorer',
  graphOpen: false,
  backToGraph: false,
  graphScope: '',
  sendOpen: false,
  selectedSeq: null,
  receive: null,
  sendDraft: null,

  setTheme: (theme) => {
    localStorage.setItem(THEME_KEY, theme)
    set({ theme })
    void call('app:set-theme', theme)
  },
  toggleTransparency: () =>
    set((s) => {
      localStorage.setItem(GLASS_KEY, s.reduceTransparency ? '0' : '1')
      return { reduceTransparency: !s.reduceTransparency }
    }),
  setConnection: (connectionId) => {
    get().releaseReceive()
    if (connectionId) localStorage.setItem(CONNECTION_KEY, connectionId)
    else localStorage.removeItem(CONNECTION_KEY)
    set({
      connectionId,
      tabs: [],
      activeTab: 0,
      selectedSeq: null,
      receiveMode: false,
      backToGraph: false,
      graphScope: '',
      sendOpen: false,
      sendDraft: null
    })
  },
  setConnectOpen: (connectOpen) => set({ connectOpen }),
  openEntity: (entityId) => {
    get().releaseReceive()
    const { tabs, graphOpen: backToGraph } = get()
    set({ view: 'explorer' })
    if (backToGraph) set({ sendOpen: false, sendDraft: null })
    const existing = tabs.findIndex((t) => t.entityId === entityId)
    if (existing >= 0) {
      set({ activeTab: existing, selectedSeq: null, graphOpen: false, backToGraph })
      return
    }
    set({ tabs: [...tabs, { entityId, subQueue: 'active' }], activeTab: tabs.length, selectedSeq: null, graphOpen: false, backToGraph })
  },
  closeTab: (index) => {
    get().releaseReceive()
    const { tabs, activeTab } = get()
    const next = tabs.filter((_, i) => i !== index)
    set({
      tabs: next,
      activeTab: Math.max(0, Math.min(activeTab > index ? activeTab - 1 : activeTab, next.length - 1)),
      selectedSeq: null,
      backToGraph: false
    })
  },
  setActiveTab: (activeTab) => {
    get().releaseReceive()
    set({ activeTab, selectedSeq: null, graphOpen: false, backToGraph: false })
  },
  setSubQueue: (subQueue) => {
    get().releaseReceive()
    set((s) => ({
      tabs: s.tabs.map((t, i) => (i === s.activeTab ? { ...t, subQueue } : t)),
      selectedSeq: null
    }))
  },
  setReceiveMode: (receiveMode) => set({ receiveMode }),
  setDetailOpen: (detailOpen) => set({ detailOpen }),
  setGraphOpen: (graphOpen) => {
    if (graphOpen) get().releaseReceive()
    set({ graphOpen, backToGraph: false, ...(graphOpen ? { view: 'explorer' as const } : {}) })
  },
  setGraphScope: (graphScope) => set({ graphScope }),
  setView: (view) => {
    if (view === 'designer') get().releaseReceive()
    set({ view, sendOpen: false, sendDraft: null })
  },
  setPaletteOpen: (paletteOpen) => set({ paletteOpen }),
  setSendOpen: (sendOpen) => set({ sendOpen, ...(sendOpen ? {} : { sendDraft: null }) }),
  cloneToSend: (sendDraft) => set({ sendDraft, sendOpen: true }),
  selectMessage: (selectedSeq) => set({ selectedSeq }),
  startReceive: (receive) => set({ receive, selectedSeq: null }),
  removeReceived: (seqs) =>
    set((s) => {
      if (!s.receive) return s
      const gone = new Set(seqs)
      const messages = s.receive.messages.filter((m) => !gone.has(m.sequenceNumber))
      return { receive: messages.length === 0 && s.receive.sessionId ? null : { ...s.receive, messages }, selectedSeq: null }
    }),
  updateLocks: (lockedUntil) =>
    set((s) =>
      s.receive && lockedUntil ? { receive: { ...s.receive, messages: s.receive.messages.map((m) => ({ ...m, lockedUntil })) } } : s
    ),
  releaseReceive: () => {
    const r = get().receive
    if (!r) return
    set({ receive: null })
    if (r.sessionId) void call('receive:release', { sessionId: r.sessionId })
  },
  notify: (message) => {
    showToast(message)
  }
}))
