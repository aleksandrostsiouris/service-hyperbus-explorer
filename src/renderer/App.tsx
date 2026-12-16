import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react'
import {
  ArrowLeft,
  Cable,
  ChevronRight,
  Info,
  Settings,
  TerminalSquare,
  Inbox,
  Layers,
  Moon,
  PanelRight,
  Plus,
  Radio,
  Search,
  Sun,
  X
} from 'lucide-react'
import { Logo } from '@renderer/components/logo'
import { SignalOrb } from '@renderer/components/signal-orb'
import { Button, Kbd } from '@renderer/components/ui/glass'
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@renderer/components/ui/resizable'
import { useDefaultLayout } from 'react-resizable-panels'
import { Skeleton } from '@renderer/components/ui/skeleton'
import { Toaster } from '@renderer/components/ui/sonner'
import { TooltipProvider } from '@renderer/components/ui/tooltip'
import { ActivityConsole, useActivityFeed } from '@renderer/features/console/activity-console'
import { GraphSkeleton } from '@renderer/features/topology/graph-skeleton'
import { ConnectionDialog } from '@renderer/features/connections/connection-dialog'
import { ConnectionMenu } from '@renderer/features/connections/connection-menu'
import { CommandPalette } from '@renderer/features/settings/command-palette'
import { MessageDetail } from '@renderer/features/messages/message-detail'
import { MessageTable } from '@renderer/features/messages/message-table'
import { EntityPropertiesDialog } from '@renderer/features/namespaces/entity-properties'
import { EntityTree } from '@renderer/features/namespaces/entity-tree'
import { SendDialog } from '@renderer/features/send/send-dialog'
import { SendPane } from '@renderer/features/topology/send-pane'
import { useActiveTab, useConnections, useEntity } from '@renderer/hooks/use-data'
import { cn } from '@renderer/lib/utils'
import { SettingsDialog } from '@renderer/features/settings/settings-dialog'
import { useActivity } from '@renderer/stores/activity-store'
import { useSettings } from '@renderer/stores/settings-store'
import { call } from '@renderer/lib/api'
import { useUi } from '@renderer/stores/ui-store'

// React Flow is only loaded when the graph is first opened.
const TopologyGraph = lazy(() => import('@renderer/features/topology/topology-graph'))

const DesignerView = lazy(() => import('@renderer/features/designer/designer-view'))

const ICON = { queue: Inbox, topic: Radio, subscription: Layers }
const THEME_ICON = { light: Sun, dark: Moon }

function useThemeEffects(): void {
  const theme = useUi((s) => s.theme)
  const reduce = useUi((s) => s.reduceTransparency)
  useEffect(() => {
    const apply = (): void => {
      document.documentElement.classList.toggle('dark', theme === 'dark')
    }
    apply()
    void call('app:set-theme', theme)
  }, [theme])
  useEffect(() => {
    document.documentElement.classList.toggle('reduce-transparency', reduce)
  }, [reduce])
  const animations = useSettings((s) => s.animations)
  useEffect(() => {
    document.documentElement.classList.toggle('no-motion', !animations)
  }, [animations])
}

function useShortcuts(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const s = useUi.getState()
      const mod = e.ctrlKey || e.metaKey
      // the designer has its own keys; only app-wide ones apply there
      if (s.view === 'designer' && !(mod && ['k', ',', '`'].includes(e.key.toLowerCase()))) return
      if (mod && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        s.setPaletteOpen(!s.paletteOpen)
      } else if (mod && e.key === '\\') {
        e.preventDefault()
        s.setDetailOpen(!s.detailOpen)
      } else if (mod && e.key.toLowerCase() === 'n') {
        e.preventDefault()
        s.setSendOpen(true)
      } else if (mod && e.key.toLowerCase() === 'w') {
        e.preventDefault()
        s.closeTab(s.activeTab)
      } else if (mod && e.key === ',') {
        e.preventDefault()
        useSettings.getState().setOpen(true)
      } else if (mod && e.key === '`') {
        e.preventDefault()
        const a = useActivity.getState()
        a.setOpen(!a.open)
      } else if (e.key === 'Escape') {
        s.setSendOpen(false)
        s.setPaletteOpen(false)
        s.setConnectOpen(false)
      }
    }
    // "Back" to the topology graph: Alt+Left or the mouse back button.
    // Works from any entity view, however it was opened.
    const back = (e?: Event): void => {
      const s = useUi.getState()
      if (s.view === 'designer' || s.graphOpen || !s.connectionId || s.connectOpen || s.sendOpen) return
      e?.preventDefault()
      s.setGraphOpen(true)
    }
    const offBack = window.api?.onBack(() => back())
    const onKeyBack = (e: KeyboardEvent): void => {
      if ((e.altKey && e.key === 'ArrowLeft') || e.key === 'BrowserBack') back(e)
    }
    const onMouseBack = (e: MouseEvent): void => {
      if (e.button === 3) back(e)
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('keydown', onKeyBack)
    window.addEventListener('mouseup', onMouseBack)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('keydown', onKeyBack)
      window.removeEventListener('mouseup', onMouseBack)
      offBack?.()
    }
  }, [])
}

/** Keep the active connection valid: pick the first saved one when none (or a removed one) is active. */
function useActiveConnection(): void {
  const { data: connections, isSuccess } = useConnections()
  const connectionId = useUi((s) => s.connectionId)
  const setConnection = useUi((s) => s.setConnection)
  useEffect(() => {
    if (!isSuccess) return
    if (connectionId && connections.some((c) => c.id === connectionId)) return
    const first = connections[0]
    if (first) setConnection(first.id)
    else if (connectionId) setConnection(null)
  }, [isSuccess, connections, connectionId, setConnection])
}

function ViewSwitch(): ReactNode {
  const view = useUi((s) => s.view)
  const setView = useUi((s) => s.setView)
  return (
    <div role="group" aria-label="View" className="squircle no-drag flex h-7 items-center gap-0.5 rounded-lg bg-white/12 p-0.5 text-xs">
      {(['explorer', 'designer'] as const).map((v) => (
        <button
          key={v}
          aria-pressed={view === v}
          onClick={() => setView(v)}
          className={cn(
            'squircle flex h-6 items-center gap-1.5 rounded-md px-2.5 capitalize',
            view === v ? 'bg-white font-semibold text-[#1b1a19]' : 'text-white/75 hover:bg-white/12'
          )}
        >
          {v}
          {v === 'designer' && <Orb />}
        </button>
      ))}
    </div>
  )
}

/** Small orb inside the Designer tab. Hidden from screen readers so the tab is still just "Designer". */
function Orb(): ReactNode {
  const animations = useSettings((s) => s.animations)
  return (
    <span aria-hidden="true" className="flex">
      {/* "idle" drifts too slowly to be seen at this size */}
      <SignalOrb state="thinking" size={18} color="#522ca0" highlight="#522ca0" paused={!animations} />
    </span>
  )
}

/** Global header, dark in both themes like the portal. */
function TopBar(): ReactNode {
  const theme = useUi((s) => s.theme)
  const setTheme = useUi((s) => s.setTheme)
  const setPaletteOpen = useUi((s) => s.setPaletteOpen)
  const ThemeIcon = THEME_ICON[theme]
  const mac = window.api?.platform === 'darwin'
  const next = theme === 'light' ? 'dark' : 'light'

  return (
    <header className={cn('drag flex h-10 shrink-0 items-center gap-4 bg-[var(--top)] pl-4 text-white', mac ? 'pl-24' : 'pr-36')}>
      <span className="flex items-center gap-2 text-[15px] font-semibold">
        <Logo className="size-6" />
        HyperBus Explorer
      </span>
      <ViewSwitch />
      <ConnectionMenu />
      <button
        onClick={() => setPaletteOpen(true)}
        className="squircle no-drag flex h-7 w-[440px] max-w-[36vw] items-center gap-2 bg-white/12 px-2.5 text-xs text-white/70 transition-colors hover:bg-white/18"
      >
        <Search size={13} />
        Search entities and commands
        <span className="ml-auto">
          <Kbd>Ctrl K</Kbd>
        </span>
      </button>
      <div className="flex-1" />
      <button
        title={`Theme: ${theme} (click for ${next})`}
        onClick={() => setTheme(next)}
        className="squircle no-drag flex h-7 w-7 items-center justify-center hover:bg-white/12"
      >
        <ThemeIcon size={15} />
      </button>
      <button
        title="Settings (Ctrl+,)"
        onClick={() => useSettings.getState().setOpen(true)}
        className="squircle no-drag flex h-7 w-7 items-center justify-center hover:bg-white/12"
      >
        <Settings size={15} />
      </button>
    </header>
  )
}

function EntityHeader(): ReactNode {
  const detailOpen = useUi((s) => s.detailOpen)
  const setDetailOpen = useUi((s) => s.setDetailOpen)
  const connectionId = useUi((s) => s.connectionId)
  const { data: connections } = useConnections()
  const { entity: e, hasTab } = useActiveTab()
  const [propsOpen, setPropsOpen] = useState(false)
  const backToGraph = useUi((s) => s.backToGraph)
  if (!e) {
    return hasTab ? (
      <div aria-busy="true" className="space-y-2 px-5 pt-3 pb-2">
        <Skeleton className="h-3 w-48" />
        <div className="flex items-center gap-3">
          <Skeleton className="size-7 rounded-lg" />
          <div className="space-y-1.5">
            <Skeleton className="h-5 w-40" />
            <Skeleton className="h-3 w-16" />
          </div>
        </div>
      </div>
    ) : null
  }
  const Icon = ICON[e.kind]
  const ns = connections?.find((c) => c.id === connectionId)?.name ?? ''
  const parent = e.ref?.kind === 'subscription' ? e.ref.topic : 'Queues'

  return (
    <div className="px-5 pt-3 pb-2">
      <div className="flex items-center gap-1 text-xs text-azure">
        {backToGraph && (
          <button
            title="Back to topology (Alt+Left)"
            onClick={() => useUi.getState().setGraphOpen(true)}
            className="squircle mr-2 flex h-5 items-center gap-1 rounded-md px-1.5 font-semibold hover:bg-[var(--glass-hover)]"
          >
            <ArrowLeft size={12} /> Topology
          </button>
        )}
        <span>Home</span>
        <ChevronRight size={11} className="text-muted" />
        <span>{ns}</span>
        <ChevronRight size={11} className="text-muted" />
        <span className="text-muted">{parent}</span>
      </div>
      <div className="mt-1 flex items-center gap-3">
        <Icon size={26} strokeWidth={1.25} className="text-azure" />
        <div className="min-w-0">
          <div className="flex items-baseline gap-2 text-xl font-semibold">
            {e.name}
            <span className="text-sm font-normal text-muted">| Service Bus Explorer</span>
          </div>
          <div className="text-xs text-muted">{e.kind === 'subscription' ? 'Subscription' : 'Queue'}</div>
        </div>
        <div className="flex-1" />
        <button
          title="Entity properties"
          onClick={() => setPropsOpen(true)}
          className="squircle flex h-8 w-8 items-center justify-center hover:bg-[var(--glass-hover)]"
        >
          <Info size={16} className="text-muted" strokeWidth={1.6} />
        </button>
        <button
          title="Toggle detail pane (Ctrl+\)"
          onClick={() => setDetailOpen(!detailOpen)}
          className="squircle flex h-8 w-8 items-center justify-center hover:bg-[var(--glass-hover)]"
        >
          <PanelRight size={16} className={detailOpen ? 'text-azure' : 'text-muted'} strokeWidth={1.6} />
        </button>
      </div>
      {propsOpen && <EntityPropertiesDialog onClose={() => setPropsOpen(false)} />}
    </div>
  )
}

function TabItem({ id, index, on }: { id: string; index: number; on: boolean }): ReactNode {
  const entity = useEntity(id)
  const setActive = useUi((s) => s.setActiveTab)
  const close = useUi((s) => s.closeTab)
  const Icon = ICON[entity?.kind ?? 'queue']
  return (
    <div
      role="tab"
      aria-selected={on}
      onClick={() => setActive(index)}
      className={cn(
        'group relative flex h-9 max-w-52 cursor-default items-center gap-2 px-3 text-xs transition-colors',
        on ? 'font-semibold text-foreground' : 'text-muted-foreground hover:text-foreground'
      )}
    >
      <Icon size={13} className={on ? 'text-azure' : ''} />
      <span className="truncate">{entity?.name ?? id}</span>
      {(entity?.counts.deadletter ?? 0) > 0 && <span className="size-1.5 rounded-full bg-danger" />}
      <button
        aria-label="Close tab"
        className="rounded-md p-0.5 opacity-0 group-hover:opacity-100 hover:bg-black/10 dark:hover:bg-white/15"
        onClick={(ev) => {
          ev.stopPropagation()
          close(index)
        }}
      >
        <X size={12} />
      </button>
      {on && <span className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-azure underline-in" />}
    </div>
  )
}

function Tabs(): ReactNode {
  const tabs = useUi((s) => s.tabs)
  const active = useUi((s) => s.activeTab)
  return (
    <div role="tablist" className="flex h-9 items-end gap-1 border-b border-[var(--surface-line)] px-3">
      {tabs.map((t, i) => (
        <TabItem key={t.entityId} id={t.entityId} index={i} on={i === active} />
      ))}
    </div>
  )
}

function MainSkeleton(): ReactNode {
  return (
    <div aria-busy="true" aria-label="Loading" className="space-y-4 p-5">
      <Skeleton className="h-3 w-56" />
      <div className="flex items-center gap-3">
        <Skeleton className="size-8 rounded-lg" />
        <Skeleton className="h-6 w-44" />
      </div>
      <Skeleton className="h-8 w-full" />
      {Array.from({ length: 8 }, (_, i) => (
        <Skeleton key={i} className="h-5 w-full" />
      ))}
    </div>
  )
}

function Welcome(): ReactNode {
  const setConnectOpen = useUi((s) => s.setConnectOpen)
  return (
    <div className="flex h-full animate-in flex-col items-center justify-center gap-3 text-center duration-300 fade-in">
      <Cable size={40} strokeWidth={1.1} className="text-azure" />
      <div className="text-xl font-semibold">Connect to a Service Bus namespace</div>
      <div className="max-w-sm text-muted">
        Add a connection string to browse queues, topics and subscriptions, peek messages, send, and manage dead-letter queues.
      </div>
      <Button variant="primary" onClick={() => setConnectOpen(true)}>
        <Plus size={14} /> Add connection
      </Button>
    </div>
  )
}

function StatusBar(): ReactNode {
  const connectionId = useUi((s) => s.connectionId)
  const { data: connections } = useConnections()
  const current = connections?.find((c) => c.id === connectionId)
  const consoleOpen = useActivity((s) => s.open)
  return (
    <footer className="flex h-6 shrink-0 items-center gap-3 border-t border-[var(--surface-line)] bg-[var(--bg)] px-4 text-[11px] text-muted">
      <span className="flex items-center gap-1.5">
        <span className={cn('size-1.5 rounded-full', current ? 'bg-ok' : 'bg-muted')} />
        {current
          ? `${current.name} · ${current.kind === 'entra' ? 'Entra ID' : 'connection string'}${current.emulator ? ' · local emulator' : ''}`
          : 'Not connected'}
      </span>
      <div className="flex-1" />
      <button
        onClick={() => useActivity.getState().setOpen(!useActivity.getState().open)}
        className={cn('squircle flex h-5 items-center gap-1.5 px-1.5 hover:bg-[var(--glass-hover)]', consoleOpen && 'text-azure')}
        title="Toggle activity console (Ctrl+`)"
      >
        <TerminalSquare size={12} /> Activity
      </button>
    </footer>
  )
}

export default function App(): ReactNode {
  useThemeEffects()
  useShortcuts()
  useActiveConnection()
  useActivityFeed()
  const detailOpen = useUi((s) => s.detailOpen)
  const connectionId = useUi((s) => s.connectionId)
  const { isSuccess, isLoading: connectionsLoading, data: connections } = useConnections()
  const noConnections = isSuccess && connections.length === 0
  const activeEntityId = useUi((s) => s.tabs[s.activeTab]?.entityId)
  const graphOpen = useUi((s) => s.graphOpen)
  const designing = useUi((s) => s.view === 'designer')
  const showDetail = detailOpen && !noConnections && !graphOpen
  const sendOpen = useUi((s) => s.sendOpen)
  const showSend = sendOpen && graphOpen && !noConnections && !!connectionId
  const layout = useDefaultLayout({
    id: 'bus-explorer',
    panelIds: showDetail ? ['tree', 'main', 'detail'] : showSend ? ['tree', 'main', 'send'] : ['tree', 'main'],
    storage: localStorage
  })

  return (
    <TooltipProvider delayDuration={300}>
      <div className="flex h-full flex-col">
        <TopBar />
        {designing ? (
          <div className="min-h-0 flex-1 bg-[var(--surface)]">
            <Suspense fallback={<MainSkeleton />}>
              <DesignerView />
            </Suspense>
          </div>
        ) : (
          <ResizablePanelGroup
            orientation="horizontal"
            className="min-h-0 flex-1"
            defaultLayout={layout.defaultLayout}
            onLayoutChanged={layout.onLayoutChanged}
          >
            <ResizablePanel
              id="tree"
              defaultSize="280px"
              minSize="200px"
              maxSize="520px"
              className="border-r border-[var(--surface-line)] bg-[var(--bg)]"
            >
              <EntityTree />
            </ResizablePanel>
            <ResizableHandle />
            <ResizablePanel id="main" minSize="420px" className="flex min-w-0 flex-col bg-[var(--surface)]">
              {connectionsLoading ? (
                <MainSkeleton />
              ) : noConnections || !connectionId ? (
                <Welcome />
              ) : graphOpen ? (
                <Suspense fallback={<GraphSkeleton />}>
                  <TopologyGraph key={connectionId} />
                </Suspense>
              ) : (
                <>
                  <Tabs />
                  <EntityHeader />
                  <div
                    key={activeEntityId}
                    className="min-h-0 flex-1 animate-in border-t border-[var(--surface-line)] duration-150 fade-in"
                  >
                    <MessageTable />
                  </div>
                </>
              )}
            </ResizablePanel>
            {showSend && (
              <>
                <ResizableHandle />
                <ResizablePanel id="send" defaultSize="400px" minSize="320px" maxSize="640px" className="bg-[var(--surface)]">
                  <SendPane key={connectionId} />
                </ResizablePanel>
              </>
            )}
            {showDetail && (
              <>
                <ResizableHandle />
                <ResizablePanel id="detail" defaultSize="400px" minSize="300px" maxSize="760px" className="bg-[var(--surface)]">
                  <div className="h-full animate-in fade-in slide-in-from-right-4 duration-200">
                    <MessageDetail />
                  </div>
                </ResizablePanel>
              </>
            )}
          </ResizablePanelGroup>
        )}
        <ActivityConsole />
        <StatusBar />
        <ConnectionDialog />
        <SendDialog />
        <SettingsDialog />
        <CommandPalette />
        <Toaster position="bottom-right" offset={36} />
      </div>
    </TooltipProvider>
  )
}
