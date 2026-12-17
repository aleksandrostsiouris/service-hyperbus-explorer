import { useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  Download,
  FilePlus2,
  FolderOpen,
  LayoutDashboard,
  Redo2,
  Save,
  ShieldCheck,
  Undo2,
  X
} from 'lucide-react'
import { emptyTopology, parseDesign, serializeDesign } from '@shared/topology/model'
import { validate, type Issue } from '@shared/topology/validate'
import { CmdBtn } from '@renderer/components/cmd-button'
import { ConfirmDialog } from '@renderer/components/ui/modal'
import { Popover, PopoverContent, PopoverTrigger } from '@renderer/components/ui/popover'
import { call } from '@renderer/lib/api'
import { useDesigner } from '@renderer/stores/designer-store'
import { cn } from '@renderer/lib/utils'
import { useUi } from '@renderer/stores/ui-store'
import { autoLayout, remove } from './actions'
import { Canvas } from './canvas'
import { ExportDialog, fileStem, type ExportKind } from './export-dialog'
import { Palette } from './palette'
import { Properties } from './properties'

const notify = (message: string): void => useUi.getState().notify(message)

async function save(): Promise<void> {
  const { topology, layout, saved } = useDesigner.getState()
  try {
    const result = await call('file:save', {
      kind: 'design',
      suggestedName: `${fileStem(topology.name)}.topology.json`,
      content: serializeDesign(topology, layout)
    })
    if (!result) return
    saved()
    notify(`Saved ${result.name}`)
  } catch (err) {
    notify((err as Error).message)
  }
}

async function open(): Promise<void> {
  try {
    const file = await call('design:open', undefined)
    if (!file) return
    const design = parseDesign(file.content)
    useDesigner.getState().load({ topology: design.topology, layout: design.layout })
    notify(`Loaded ${file.name}`)
  } catch (err) {
    notify((err as Error).message)
  }
}

/** Delete, undo, redo and save. Ignored while typing, where the field handles them itself. */
function useDesignerKeys(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const target = e.target as HTMLElement
      const typing = target.closest('input, textarea, select, .cm-editor, [role="dialog"]')
      const mod = e.ctrlKey || e.metaKey
      const key = e.key.toLowerCase()
      const s = useDesigner.getState()
      if (mod && key === 's') {
        e.preventDefault()
        void save()
      } else if (typing) return
      else if (e.key === 'Delete' || e.key === 'Backspace') remove(s.selection)
      else if (mod && key === 'z' && !e.shiftKey) s.undo()
      else if (mod && (key === 'y' || (key === 'z' && e.shiftKey))) s.redo()
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}

function Issues({ issues, onClose }: { issues: Issue[]; onClose: () => void }): ReactNode {
  const topology = useDesigner((s) => s.topology)
  const go = (id: string): void => {
    const kind = topology.topics.some((x) => x.id === id)
      ? 'topic'
      : topology.subscriptions.some((x) => x.id === id)
        ? 'subscription'
        : 'message'
    useDesigner.getState().select({ kind, id })
  }
  return (
    <div
      role="region"
      aria-label="Validation"
      className="max-h-40 shrink-0 overflow-y-auto border-t border-[var(--surface-line)] px-4 py-2 text-xs"
    >
      <div className="flex items-center gap-2 pb-1 font-semibold">
        Validation
        <div className="flex-1" />
        <button aria-label="Close validation" onClick={onClose}>
          <X size={13} />
        </button>
      </div>
      {issues.length === 0 && (
        <div className="flex items-center gap-2 text-ok">
          <CheckCircle2 size={13} /> No problems found.
        </div>
      )}
      {issues.map((issue, i) => (
        <button
          key={i}
          onClick={() => issue.targetId && go(issue.targetId)}
          className="flex w-full items-start gap-2 rounded-md py-0.5 text-left hover:bg-[var(--glass-hover)]"
        >
          <AlertCircle size={13} className={issue.level === 'error' ? 'mt-0.5 shrink-0 text-danger' : 'mt-0.5 shrink-0 text-muted'} />
          <span className="w-14 shrink-0 text-muted">{issue.level === 'error' ? 'Error' : 'Warning'}</span>
          <span className="min-w-0 break-words">{issue.message}</span>
        </button>
      ))}
    </div>
  )
}

const EXPORTS: { kind: ExportKind; label: string; detail: string }[] = [
  { kind: 'asyncapi', label: 'AsyncAPI', detail: 'Document of the topology' },
  { kind: 'bicep', label: 'Bicep', detail: 'Deploy to Azure' },
  { kind: 'csharp', label: 'C#', detail: 'Message classes into a folder' },
  { kind: 'emulator', label: 'Local emulator', detail: 'Config.json for docker compose' }
]

export default function DesignerView(): ReactNode {
  const topology = useDesigner((s) => s.topology)
  const dirty = useDesigner((s) => s.dirty)
  const canUndo = useDesigner((s) => s.past.length > 0)
  const canRedo = useDesigner((s) => s.future.length > 0)
  const issues = useMemo(() => validate(topology), [topology])
  const errors = issues.filter((i) => i.level === 'error').length
  const [showIssues, setShowIssues] = useState(false)
  const [exporting, setExporting] = useState<ExportKind | null>(null)
  const [exportMenu, setExportMenu] = useState(false)
  const [confirmNew, setConfirmNew] = useState(false)
  useDesignerKeys()

  const reset = (): void => {
    useDesigner.getState().load({ topology: emptyTopology(), layout: {} })
    setConfirmNew(false)
  }
  const exportAs = (kind: ExportKind): void => {
    if (errors) {
      setShowIssues(true)
      notify(`Fix ${errors} error${errors > 1 ? 's' : ''} before exporting`)
    } else setExporting(kind)
  }

  return (
    <div className="flex h-full min-h-0 animate-in flex-col duration-150 fade-in">
      <div className="border-b border-[var(--surface-line)] px-5 pt-3 pb-1">
        <div className="truncate text-xl font-semibold">{topology.name || 'Untitled topology'}</div>
        <div className="text-xs text-muted">Topology Designer · design only, never changes a namespace</div>
        <div
          role="toolbar"
          aria-label="Designer commands"
          className="-mx-2.5 mt-1.5 flex flex-wrap items-center [&_svg]:text-[#744bb8] dark:[&_svg]:text-[#aa8bd8]"
        >
          <CmdBtn icon={FilePlus2} onClick={() => (dirty ? setConfirmNew(true) : reset())}>
            New
          </CmdBtn>
          <CmdBtn icon={FolderOpen} onClick={() => void open()}>
            Load
          </CmdBtn>
          <CmdBtn icon={Save} onClick={() => void save()} title="Ctrl+S">
            Save{dirty ? ' •' : ''}
          </CmdBtn>
          <span className="mx-1 h-4 w-px bg-[var(--surface-line)]" />
          <CmdBtn icon={Undo2} title="Undo (Ctrl+Z)" disabled={!canUndo} onClick={() => useDesigner.getState().undo()}>
            Undo
          </CmdBtn>
          <CmdBtn icon={Redo2} title="Redo (Ctrl+Y)" disabled={!canRedo} onClick={() => useDesigner.getState().redo()}>
            Redo
          </CmdBtn>
          <CmdBtn icon={LayoutDashboard} onClick={autoLayout}>
            Auto-layout
          </CmdBtn>
          <CmdBtn icon={ShieldCheck} onClick={() => setShowIssues(!showIssues)} aria-pressed={showIssues}>
            Validate
            {issues.length > 0 && (
              <span className={cn('tabular-nums', errors ? 'text-danger' : 'text-muted')}>{errors || issues.length}</span>
            )}
          </CmdBtn>
          <span className="mx-1 h-4 w-px bg-[var(--surface-line)]" />
          <Popover open={exportMenu} onOpenChange={setExportMenu}>
            <PopoverTrigger asChild>
              <CmdBtn icon={Download}>
                Export
                <ChevronDown size={13} className="text-muted" />
              </CmdBtn>
            </PopoverTrigger>
            <PopoverContent align="start" className="w-64 p-1">
              {EXPORTS.map(({ kind, label, detail }) => (
                <button
                  key={kind}
                  className="squircle block w-full rounded-lg px-2.5 py-1.5 text-left text-xs hover:bg-[var(--glass-hover)]"
                  onClick={() => {
                    setExportMenu(false)
                    exportAs(kind)
                  }}
                >
                  <div className="font-medium">{label}</div>
                  <div className="text-[11px] text-muted">{detail}</div>
                </button>
              ))}
            </PopoverContent>
          </Popover>
        </div>
      </div>
      <div className="flex min-h-0 flex-1">
        <Palette />
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="min-h-0 flex-1">
            <Canvas issues={issues} />
          </div>
          {showIssues && <Issues issues={issues} onClose={() => setShowIssues(false)} />}
        </div>
        <Properties />
      </div>
      {exporting && <ExportDialog kind={exporting} onClose={() => setExporting(null)} />}
      {confirmNew && (
        <ConfirmDialog
          title="Start a new topology?"
          confirmLabel="Discard and start new"
          danger
          onClose={() => setConfirmNew(false)}
          onConfirm={reset}
        >
          This design has changes that are not saved to a file. They will be lost.
        </ConfirmDialog>
      )}
    </div>
  )
}
