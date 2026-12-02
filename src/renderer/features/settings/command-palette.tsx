import type { ReactNode } from 'react'
import { Inbox, Layers, Monitor, Moon, PanelRight, Plus, Send, Settings, Sun, TerminalSquare } from 'lucide-react'
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@renderer/components/ui/command'
import { Skeleton } from '@renderer/components/ui/skeleton'
import { flattenEntities, useEntities } from '@renderer/hooks/use-data'
import { useActivity } from '@renderer/stores/activity-store'
import { useSettings } from '@renderer/stores/settings-store'
import { useUi } from '@renderer/stores/ui-store'

const ICON = { queue: Inbox, topic: Inbox, subscription: Layers }

export function CommandPalette(): ReactNode {
  const open = useUi((s) => s.paletteOpen)
  const setOpen = useUi((s) => s.setPaletteOpen)
  const { data, isLoading } = useEntities()
  const ui = useUi.getState()
  const entities = data ? flattenEntities(data).filter((e) => e.kind !== 'topic') : []
  const run = (fn: () => void) => () => {
    setOpen(false)
    fn()
  }

  const actions = [
    { l: 'Add connection', i: Plus, f: () => ui.setConnectOpen(true) },
    { l: 'Settings', i: Settings, f: () => useSettings.getState().setOpen(true) },
    { l: 'Send message', i: Send, f: () => ui.setSendOpen(true) },
    { l: 'Toggle detail pane', i: PanelRight, f: () => ui.setDetailOpen(!useUi.getState().detailOpen) },
    { l: 'Toggle activity console', i: TerminalSquare, f: () => useActivity.getState().setOpen(!useActivity.getState().open) },
    { l: 'Theme: Light', i: Sun, f: () => ui.setTheme('light') },
    { l: 'Theme: Dark', i: Moon, f: () => ui.setTheme('dark') },
    { l: 'Toggle reduce transparency', i: Monitor, f: () => ui.toggleTransparency() }
  ]

  return (
    <CommandDialog open={open} onOpenChange={setOpen} showCloseButton={false} className="sm:max-w-[580px]">
      <CommandInput placeholder="Go to entity or run a command…" autoFocus />
      <CommandList className="max-h-[360px]">
        <CommandEmpty>No results.</CommandEmpty>
        {isLoading && (
          <div aria-busy="true" className="space-y-2 px-3 py-2">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-5 w-full" />
            ))}
          </div>
        )}
        {entities.length > 0 && (
          <CommandGroup heading="Entities">
            {entities.map((e) => {
              const Icon = ICON[e.kind]
              return (
                <CommandItem key={e.id} value={`${e.kind} ${e.name}`} onSelect={run(() => ui.openEntity(e.id))} className="h-9 rounded-xl">
                  <Icon className="text-azure" />
                  {e.name}
                  <span className="ml-auto text-xs text-muted-foreground">{e.kind}</span>
                </CommandItem>
              )
            })}
          </CommandGroup>
        )}
        <CommandGroup heading="Actions">
          {actions.map((a) => (
            <CommandItem key={a.l} value={a.l} onSelect={run(a.f)} className="h-9 rounded-xl">
              <a.i className="text-muted-foreground" />
              {a.l}
            </CommandItem>
          ))}
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  )
}
