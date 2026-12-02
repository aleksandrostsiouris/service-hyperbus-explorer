import { create } from 'zustand'

export type Density = 'compact' | 'comfortable'

const KEY = 'bus-explorer.settings'

interface Persisted {
  pageSize: number
  density: Density
  hiddenColumns: string[]
}

const defaults: Persisted = { pageSize: 100, density: 'compact', hiddenColumns: [] }

function load(): Persisted {
  try {
    const raw = localStorage.getItem(KEY)
    return raw ? { ...defaults, ...(JSON.parse(raw) as Partial<Persisted>) } : defaults
  } catch {
    return defaults
  }
}

interface SettingsState extends Persisted {
  open: boolean
  setOpen: (open: boolean) => void
  setPageSize: (n: number) => void
  setDensity: (d: Density) => void
  toggleColumn: (id: string) => void
}

const persist = (s: Persisted): void =>
  localStorage.setItem(KEY, JSON.stringify({ pageSize: s.pageSize, density: s.density, hiddenColumns: s.hiddenColumns }))

export const useSettings = create<SettingsState>((set, get) => ({
  ...load(),
  open: false,
  setOpen: (open) => set({ open }),
  setPageSize: (pageSize) => {
    set({ pageSize })
    persist(get())
  },
  setDensity: (density) => {
    set({ density })
    persist(get())
  },
  toggleColumn: (id) => {
    const hidden = new Set(get().hiddenColumns)
    if (hidden.has(id)) hidden.delete(id)
    else hidden.add(id)
    set({ hiddenColumns: [...hidden] })
    persist(get())
  }
}))
