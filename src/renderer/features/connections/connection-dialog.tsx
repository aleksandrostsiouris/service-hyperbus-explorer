import { useState, type ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertCircle, Copy, LogIn, LogOut, Search } from 'lucide-react'
import { Button, MessageBar } from '@renderer/components/ui/glass'
import { Input } from '@renderer/components/ui/input'
import { Textarea } from '@renderer/components/ui/textarea'
import { Field, Modal } from '@renderer/components/ui/modal'
import { Skeleton } from '@renderer/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@renderer/components/ui/tabs'
import { ApiError, call } from '@renderer/lib/api'
import type { ConnectionInfo } from '@renderer/lib/types'
import { useUi } from '@renderer/stores/ui-store'

const EMULATOR_CS =
  'Endpoint=sb://localhost:5673;SharedAccessKeyName=RootManageSharedAccessKey;SharedAccessKey=SAS_KEY_VALUE;UseDevelopmentEmulator=true;'

const messageOf = (err: unknown): string | null => (err instanceof ApiError ? err.detail.message : err ? 'Unexpected error' : null)

/** Shared success handling: refresh the list, switch to the new connection, close the dialog. */
function useConnected(): (info: ConnectionInfo) => Promise<void> {
  const qc = useQueryClient()
  const setConnection = useUi((s) => s.setConnection)
  const setOpen = useUi((s) => s.setConnectOpen)
  const notify = useUi((s) => s.notify)
  return async (info) => {
    await qc.invalidateQueries({ queryKey: ['connections'] })
    setConnection(info.id)
    setOpen(false)
    notify(`Connected to ${info.name}`)
  }
}

function EntraTab(): ReactNode {
  const qc = useQueryClient()
  const onConnected = useConnected()
  const [accountId, setAccountId] = useState<string | null>(null)
  const [filter, setFilter] = useState('')
  const [manual, setManual] = useState('')

  const accounts = useQuery({ queryKey: ['accounts'], queryFn: () => call('auth:accounts', undefined) })
  const active = accountId ?? accounts.data?.[0]?.id ?? null

  const signIn = useMutation({
    mutationFn: (copyLink: boolean) => call('auth:sign-in', { copyLink }),
    onSuccess: async (acc) => {
      await qc.invalidateQueries({ queryKey: ['accounts'] })
      setAccountId(acc.id)
    }
  })
  const signOut = useMutation({
    mutationFn: (id: string) => call('auth:sign-out', { accountId: id }),
    onSuccess: async () => {
      setAccountId(null)
      await qc.invalidateQueries({ queryKey: ['accounts'] })
    }
  })
  const discovery = useQuery({
    queryKey: ['discovery', active],
    enabled: !!active,
    retry: false,
    queryFn: () => call('discovery:namespaces', { accountId: active as string })
  })
  const connect = useMutation({
    mutationFn: (v: { name: string; namespace: string }) => call('connections:add-entra', { accountId: active as string, ...v }),
    onSuccess: onConnected
  })

  const list = (discovery.data ?? []).filter((n) =>
    `${n.name} ${n.subscriptionName} ${n.resourceGroup}`.toLowerCase().includes(filter.toLowerCase())
  )
  const error = messageOf(signIn.error) ?? messageOf(connect.error)

  if (accounts.isLoading) {
    return (
      <div aria-busy="true" className="mt-4 space-y-3">
        <Skeleton className="h-4 w-64" />
        <Skeleton className="h-8 w-44" />
      </div>
    )
  }

  if (!accounts.data?.length) {
    return (
      <div className="mt-4 space-y-3">
        <p className="text-[13px] text-muted-foreground">
          Sign in with Microsoft Entra ID. No keys are stored: access uses your own Azure role assignments. Your browser opens to sign in.
        </p>
        {error && (
          <MessageBar tone="error" icon={<AlertCircle size={15} />}>
            {error}
          </MessageBar>
        )}
        {signIn.isPending && signIn.variables && (
          <p className="text-xs text-muted-foreground">Link copied. Paste it into a browser on this computer and sign in there.</p>
        )}
        <div className="flex items-center gap-2">
          <Button
            variant="primary"
            loading={signIn.isPending && !signIn.variables}
            disabled={signIn.isPending}
            onClick={() => signIn.mutate(false)}
          >
            {!signIn.isPending && <LogIn size={14} />}{' '}
            {signIn.isPending && !signIn.variables ? 'Waiting for sign-in…' : 'Sign in with Microsoft'}
          </Button>
          <Button loading={signIn.isPending && !!signIn.variables} disabled={signIn.isPending} onClick={() => signIn.mutate(true)}>
            {!(signIn.isPending && signIn.variables) && <Copy size={14} />}{' '}
            {signIn.isPending && signIn.variables ? 'Waiting for sign-in…' : 'Copy sign-in link'}
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div className="mt-4 space-y-3">
      <div className="flex items-center gap-2 text-xs">
        <span className="text-muted-foreground">Signed in as</span>
        <select
          value={active ?? ''}
          onChange={(e) => setAccountId(e.target.value)}
          className="h-7 rounded-lg border bg-background px-2 text-xs"
        >
          {accounts.data.map((a) => (
            <option key={a.id} value={a.id}>
              {a.username}
            </option>
          ))}
        </select>
        <div className="flex-1" />
        <Button size="sm" loading={signIn.isPending} onClick={() => signIn.mutate(false)}>
          {!signIn.isPending && <LogIn size={12} />} Add account
        </Button>
        <Button size="sm" variant="ghost" onClick={() => active && signOut.mutate(active)}>
          <LogOut size={12} /> Sign out
        </Button>
      </div>

      <Field label="Namespaces you can access" hint="Listing needs the Reader role on the subscription or namespace.">
        <div className="relative">
          <Search size={13} className="absolute top-2.5 left-2.5 text-muted-foreground" />
          <Input className="pl-8 text-xs" placeholder="Filter namespaces" value={filter} onChange={(e) => setFilter(e.target.value)} />
        </div>
      </Field>
      <div className="max-h-52 overflow-auto rounded-xl border">
        {discovery.isLoading && (
          <div aria-busy="true" className="space-y-3 p-3">
            {[0, 1, 2].map((i) => (
              <div key={i} className="space-y-1.5">
                <Skeleton className="h-3.5 w-40" />
                <Skeleton className="h-2.5 w-64" />
              </div>
            ))}
          </div>
        )}
        {discovery.error && <div className="p-3 text-xs text-danger">{messageOf(discovery.error)}</div>}
        {discovery.data && list.length === 0 && (
          <div className="p-3 text-xs text-muted-foreground">No namespaces found. Enter one below.</div>
        )}
        {list.map((n) => (
          <button
            key={`${n.subscriptionId}/${n.name}`}
            disabled={connect.isPending}
            onClick={() => connect.mutate({ name: n.name, namespace: n.fqdn })}
            className="flex w-full items-center gap-3 border-b px-3 py-2 text-left last:border-b-0 hover:bg-accent disabled:opacity-50"
          >
            <div className="min-w-0 flex-1">
              <div className="truncate text-[13px] font-semibold">{n.name}</div>
              <div className="truncate text-[11px] text-muted-foreground">
                {n.subscriptionName} · {n.resourceGroup} · {n.location}
              </div>
            </div>
            <span className="text-[11px] text-muted-foreground">{n.sku}</span>
          </button>
        ))}
      </div>

      <Field label="Or enter a namespace" hint="Use this when you cannot list subscriptions but have data roles on the namespace.">
        <div className="flex gap-2">
          <Input
            className="text-xs"
            placeholder="contoso or contoso.servicebus.windows.net"
            value={manual}
            onChange={(e) => setManual(e.target.value)}
          />
          <Button
            variant="primary"
            loading={connect.isPending}
            disabled={!manual.trim()}
            onClick={() => connect.mutate({ name: manual.trim().split('.')[0] ?? manual.trim(), namespace: manual.trim() })}
          >
            {connect.isPending ? 'Connecting…' : 'Connect'}
          </Button>
        </div>
      </Field>
      {error && (
        <MessageBar tone="error" icon={<AlertCircle size={15} />}>
          {error}
        </MessageBar>
      )}
    </div>
  )
}

function ConnectionStringTab(): ReactNode {
  const onConnected = useConnected()
  const [name, setName] = useState('')
  const [cs, setCs] = useState('')
  const [port, setPort] = useState('5300')
  const emulator = /UseDevelopmentEmulator=true/i.test(cs)

  const add = useMutation({
    mutationFn: () =>
      call('connections:add', { name, connectionString: cs, ...(emulator ? { managementPort: Number(port) || 5300 } : {}) }),
    onSuccess: async (info) => {
      await onConnected(info)
      setName('')
      setCs('')
    }
  })
  const error = messageOf(add.error)

  return (
    <div className="mt-4 space-y-3">
      <Field label="Display name">
        <Input className="text-xs" value={name} onChange={(e) => setName(e.target.value)} placeholder="contoso-prod" />
      </Field>
      <Field label="Connection string" hint="Stored encrypted with your OS keychain and never shown again.">
        <Textarea
          className="field-sizing-fixed min-w-0 resize-none break-all font-mono text-[11.5px]"
          rows={3}
          value={cs}
          onChange={(e) => setCs(e.target.value)}
          placeholder="Endpoint=sb://<namespace>.servicebus.windows.net/;SharedAccessKeyName=…;SharedAccessKey=…"
          spellCheck={false}
        />
      </Field>
      {emulator && (
        <Field label="Emulator management port" hint="HTTP port used to list queues, topics and subscriptions (default 5300).">
          <Input className="text-xs" value={port} onChange={(e) => setPort(e.target.value)} />
        </Field>
      )}
      <button
        type="button"
        className="text-xs text-azure hover:underline"
        onClick={() => {
          setName(name || 'Local emulator')
          setCs(EMULATOR_CS)
        }}
      >
        Use the local emulator from docker-compose
      </button>
      {error && (
        <MessageBar tone="error" icon={<AlertCircle size={15} />}>
          {error}
        </MessageBar>
      )}
      <div className="flex justify-end">
        <Button variant="primary" loading={add.isPending} disabled={!name.trim() || cs.trim().length < 10} onClick={() => add.mutate()}>
          {add.isPending ? 'Connecting…' : 'Connect'}
        </Button>
      </div>
    </div>
  )
}

const tabClass =
  'flex-none px-1 text-muted-foreground data-[state=active]:text-foreground focus-visible:border-transparent focus-visible:ring-0 focus-visible:outline-none'

export function ConnectionDialog(): ReactNode {
  const open = useUi((s) => s.connectOpen)
  const setOpen = useUi((s) => s.setConnectOpen)
  if (!open) return null
  return (
    <Modal
      title="Add connection"
      subtitle="Service Bus namespace"
      onClose={() => setOpen(false)}
      width={580}
      dismissable={false}
      autoFocus={false}
    >
      <Tabs defaultValue="entra" className="mt-3 min-w-0">
        <TabsList variant="line" className="w-full justify-start gap-4 border-b p-0 pb-1">
          <TabsTrigger value="entra" className={tabClass}>
            Microsoft Entra ID
          </TabsTrigger>
          <TabsTrigger value="cs" className={tabClass}>
            Connection string
          </TabsTrigger>
        </TabsList>
        <TabsContent value="entra">
          <EntraTab />
        </TabsContent>
        <TabsContent value="cs">
          <ConnectionStringTab />
        </TabsContent>
      </Tabs>
    </Modal>
  )
}
