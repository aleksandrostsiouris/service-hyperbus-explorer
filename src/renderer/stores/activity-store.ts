import { create } from 'zustand'
import { call } from '@renderer/lib/api'
import type { ActivityEntry, ActivityLevel } from '@renderer/lib/types'

const MAX = 1000

interface ActivityState {
  entries: ActivityEntry[]
  open: boolean
  height: number
  levels: Record<ActivityLevel, boolean>
  add: (entry: ActivityEntry) => void
  hydrate: () => Promise<void>
  clear: () => void
  setOpen: (open: boolean) => void
  setHeight: (height: number) => void
  toggleLevel: (level: ActivityLevel) => void
}

export const useActivity = create<ActivityState>((set, get) => ({
  entries: [],
  open: localStorage.getItem('bus-explorer.console') === '1',
  height: Number(localStorage.getItem('bus-explorer.consoleHeight')) || 200,
  levels: { info: true, success: true, warn: true, error: true },
  add: (entry) =>
    set((s) => {
      if (s.entries.some((e) => e.id === entry.id)) return s
      const next = [...s.entries, entry]
      return { entries: next.length > MAX ? next.slice(-MAX) : next }
    }),
  hydrate: async () => {
    const history = await call('activity:history', undefined)
    set((s) => {
      const known = new Set(s.entries.map((e) => e.id))
      return { entries: [...history.filter((h) => !known.has(h.id)), ...s.entries].sort((a, b) => a.id - b.id) }
    })
  },
  clear: () => {
    set({ entries: [] })
    void call('activity:clear', undefined)
  },
  setOpen: (open) => {
    localStorage.setItem('bus-explorer.console', open ? '1' : '0')
    set({ open })
  },
  setHeight: (height) => {
    const clamped = Math.max(96, Math.min(560, Math.round(height)))
    localStorage.setItem('bus-explorer.consoleHeight', String(clamped))
    set({ height: clamped })
  },
  toggleLevel: (level) => set({ levels: { ...get().levels, [level]: !get().levels[level] } })
}))
