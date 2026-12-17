import { Choice } from '@renderer/components/choice'
import { lazy, Suspense, useMemo, useState, type ReactNode } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { AlertCircle, CheckCircle2, Copy, Download, FolderOpen, RefreshCw } from 'lucide-react'
import { applications, toAsyncApi } from '@shared/topology/asyncapi'
import { toBicep } from '@shared/topology/bicep'
import { defaultNamespace, withTypeNames } from '@shared/topology/csharp'
import { toEmulatorConfig } from '@shared/topology/emulator'
import { Button, MessageBar } from '@renderer/components/ui/glass'
import { Input } from '@renderer/components/ui/input'
import { Switch } from '@renderer/components/ui/switch'
import { Field, Modal } from '@renderer/components/ui/modal'
import { Skeleton } from '@renderer/components/ui/skeleton'
import { ApiError, call } from '@renderer/lib/api'
import { useDesigner } from '@renderer/stores/designer-store'
import { useUi } from '@renderer/stores/ui-store'

const CodeViewer = lazy(() => import('@renderer/components/code-viewer'))

export type ExportKind = 'asyncapi' | 'bicep' | 'csharp' | 'emulator'

const TITLES: Record<ExportKind, string> = {
  asyncapi: 'Export AsyncAPI',
  bicep: 'Export Bicep',
  csharp: 'Export C#',
  emulator: 'Export local emulator'
}

const INSTALL = 'winget install -e --id Microsoft.Bicep'

export const fileStem = (name: string): string =>
  name
    .trim()
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'topology'

async function copy(text: string, message: string): Promise<void> {
  await navigator.clipboard.writeText(text)
  useUi.getState().notify(message)
}

function Preview({ kind, content, fileName }: { kind: Exclude<ExportKind, 'csharp'>; content: string; fileName: string }): ReactNode {
  return (
    <>
      <div className="h-[52vh] overflow-auto rounded-lg border bg-background p-1">
        <Suspense fallback={<Skeleton className="h-full w-full" />}>
          <CodeViewer value={content} language="text" />
        </Suspense>
      </div>
      <div className="mt-4 flex justify-end gap-2">
        <Button onClick={() => void copy(content, 'Copied to clipboard')}>
          <Copy size={14} /> Copy
        </Button>
        <Button
          variant="primary"
          onClick={() =>
            void call('file:save', { kind, suggestedName: fileName, content }).then(
              (saved) => saved && useUi.getState().notify(`Saved ${saved.name}`),
              (err: Error) => useUi.getState().notify(err.message)
            )
          }
        >
          <Download size={14} /> Download
        </Button>
      </div>
    </>
  )
}

function AsyncApiExport(): ReactNode {
  const topology = useDesigner((s) => s.topology)
  const apps = useMemo(() => applications(topology), [topology])
  const [app, setApp] = useState('')
  const content = useMemo(
    () => toAsyncApi(topology, app ? { mode: 'application', application: app } : { mode: 'overview' }),
    [topology, app]
  )
  return (
    <>
      <label className="mb-3 flex items-center gap-2 text-xs">
        Describe
        <Choice
          label="Describe"
          className="w-auto"
          value={app}
          onChange={setApp}
          options={[
            { value: '', label: 'Topology overview (all applications)' },
            ...apps.map((a) => ({ value: a, label: `Application: ${a}` }))
          ]}
        />
      </label>
      <Preview kind="asyncapi" content={content} fileName={`${fileStem(app ? `${topology.name}-${app}` : topology.name)}.asyncapi.yaml`} />
    </>
  )
}

function BicepExport(): ReactNode {
  const topology = useDesigner((s) => s.topology)
  const [existing, setExisting] = useState(false)
  const cli = useQuery({ queryKey: ['bicep-cli'], queryFn: () => call('tools:bicep', undefined), staleTime: 0 })
  const content = useMemo(() => toBicep(topology, { existingNamespace: existing }), [topology, existing])

  if (cli.isPending) return <Skeleton className="h-40 w-full" />
  if (!cli.data?.version) {
    return (
      <div className="space-y-3 text-xs">
        <MessageBar tone="error" icon={<AlertCircle size={15} />}>
          Install the Bicep CLI to export Bicep.
        </MessageBar>
        <div className="flex items-center gap-2">
          <code className="flex-1 rounded-lg border bg-background px-3 py-2 font-mono select-text">{INSTALL}</code>
          <Button onClick={() => void copy(INSTALL, 'Command copied')}>
            <Copy size={14} /> Copy
          </Button>
        </div>
        <div className="flex justify-end">
          <Button variant="primary" loading={cli.isFetching} onClick={() => void cli.refetch()}>
            {!cli.isFetching && <RefreshCw size={14} />} Check again
          </Button>
        </div>
      </div>
    )
  }
  return (
    <>
      <label className="mb-2 flex items-center gap-2 text-xs">
        <Switch checked={existing} onCheckedChange={setExisting} />
        Use an existing namespace
      </label>
      <div className="mb-3 text-[11px] text-muted">
        Redeploying does not delete topics, subscriptions or rules you removed from the design.
      </div>
      <Preview kind="bicep" content={content} fileName={`${fileStem(topology.name)}.bicep`} />
    </>
  )
}

function EmulatorExport(): ReactNode {
  const topology = useDesigner((s) => s.topology)
  const { content, notes } = useMemo(() => toEmulatorConfig(topology), [topology])
  return (
    <>
      <div className="mb-3 space-y-1 text-[11px] text-muted">
        <div>
          Save it over <code>emulator/Config.json</code>, then run <code>docker compose restart</code>. The emulator only reads this file at
          startup and replaces what it had.
        </div>
        {notes.map((n) => (
          <div key={n} className="text-amber-500">
            {n}
          </div>
        ))}
      </div>
      <Preview kind="emulator" content={content} fileName="Config.json" />
    </>
  )
}

function CSharpExport(): ReactNode {
  const topology = useDesigner((s) => s.topology)
  const [namespace, setNamespace] = useState(() => defaultNamespace(topology.name))
  const run = useMutation({
    mutationFn: () =>
      call('csharp:export', { asyncapi: toAsyncApi(withTypeNames(topology), { mode: 'overview' }), namespace: namespace.trim() })
  })
  return (
    <div className="space-y-3">
      <Field label="Namespace" hint="Classes are generated with AsyncAPI Modelina, one file per type.">
        <Input aria-label="Namespace" className="text-xs" value={namespace} onChange={(e) => setNamespace(e.target.value)} />
      </Field>
      {run.error && (
        <MessageBar tone="error" icon={<AlertCircle size={15} />}>
          {run.error instanceof ApiError ? run.error.detail.message : run.error.message}
        </MessageBar>
      )}
      {run.data && (
        <MessageBar icon={<CheckCircle2 size={15} />}>
          <div className="select-text">
            Wrote {run.data.files.length} file(s) to {run.data.directory}
            <div className="mt-1 max-h-32 overflow-y-auto font-mono text-[11px] text-muted">{run.data.files.join(', ')}</div>
          </div>
        </MessageBar>
      )}
      <div className="flex justify-end">
        <Button variant="primary" loading={run.isPending} disabled={!namespace.trim()} onClick={() => run.mutate()}>
          {!run.isPending && <FolderOpen size={14} />} Choose folder and generate
        </Button>
      </div>
    </div>
  )
}

export function ExportDialog({ kind, onClose }: { kind: ExportKind; onClose: () => void }): ReactNode {
  return (
    <Modal title={TITLES[kind]} width={kind === 'csharp' ? 520 : 760} onClose={onClose}>
      <div className="mt-3">
        {kind === 'csharp' ? (
          <CSharpExport />
        ) : kind === 'emulator' ? (
          <EmulatorExport />
        ) : kind === 'bicep' ? (
          <BicepExport />
        ) : (
          <AsyncApiExport />
        )}
      </div>
    </Modal>
  )
}
