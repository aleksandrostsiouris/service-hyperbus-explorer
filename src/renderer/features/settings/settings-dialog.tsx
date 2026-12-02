import type { ReactNode } from 'react'
import { Modal } from '@renderer/components/ui/modal'
import { Label } from '@renderer/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@renderer/components/ui/select'
import { Switch } from '@renderer/components/ui/switch'
import { useActivity } from '@renderer/stores/activity-store'
import { useSettings, type Density } from '@renderer/stores/settings-store'
import { useUi } from '@renderer/stores/ui-store'
import type { Theme } from '@shared/ipc'

function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }): ReactNode {
  return (
    <div className="flex items-center justify-between gap-4 border-b border-border py-3 last:border-b-0">
      <div>
        <Label className="text-[13px]">{label}</Label>
        {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
      </div>
      {children}
    </div>
  )
}

export function SettingsDialog(): ReactNode {
  const open = useSettings((s) => s.open)
  const setOpen = useSettings((s) => s.setOpen)
  const { pageSize, density, animations, setPageSize, setDensity, setAnimations } = useSettings()
  const theme = useUi((s) => s.theme)
  const setTheme = useUi((s) => s.setTheme)
  const reduce = useUi((s) => s.reduceTransparency)
  const toggleTransparency = useUi((s) => s.toggleTransparency)
  const consoleOpen = useActivity((s) => s.open)
  const setConsoleOpen = useActivity((s) => s.setOpen)

  if (!open) return null
  return (
    <Modal title="Settings" onClose={() => setOpen(false)} width={520}>
      <div className="mt-3">
        <Row label="Theme">
          <Select value={theme} onValueChange={(v) => setTheme(v as Theme)}>
            <SelectTrigger className="w-36">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="light">Light</SelectItem>
              <SelectItem value="dark">Dark</SelectItem>
            </SelectContent>
          </Select>
        </Row>
        <Row label="Table density" hint="Row height in message lists.">
          <Select value={density} onValueChange={(v) => setDensity(v as Density)}>
            <SelectTrigger className="w-36">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="compact">Compact</SelectItem>
              <SelectItem value="comfortable">Comfortable</SelectItem>
            </SelectContent>
          </Select>
        </Row>
        <Row label="Peek page size" hint="Messages loaded per page.">
          <Select value={String(pageSize)} onValueChange={(v) => setPageSize(Number(v))}>
            <SelectTrigger className="w-36">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {[50, 100, 200, 500].map((n) => (
                <SelectItem key={n} value={String(n)}>
                  {n} messages
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Row>
        <Row label="Animations" hint="Smooth transitions. Turn off if you prefer none (also follows your OS reduced-motion setting).">
          <Switch checked={animations} onCheckedChange={setAnimations} />
        </Row>
        <Row label="Reduce transparency" hint="Solid surfaces instead of glass on controls.">
          <Switch checked={reduce} onCheckedChange={toggleTransparency} />
        </Row>
        <Row label="Activity console" hint="Show the Service Bus activity log at the bottom (Ctrl+`).">
          <Switch checked={consoleOpen} onCheckedChange={setConsoleOpen} />
        </Row>
      </div>
    </Modal>
  )
}
