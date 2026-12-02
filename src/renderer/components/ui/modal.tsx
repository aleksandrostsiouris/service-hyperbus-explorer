import { useState, type ReactNode } from 'react'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle
} from '@renderer/components/ui/alert-dialog'
import { Button } from '@renderer/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@renderer/components/ui/dialog'
import { Input } from '@renderer/components/ui/input'
import { Label } from '@renderer/components/ui/label'
import { Progress } from '@renderer/components/ui/progress'
import { Spinner } from '@renderer/components/ui/spinner'

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }): ReactNode {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs font-semibold">{label}</Label>
      {children}
      {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  )
}

/** Standard modal: shadcn Dialog (focus trap, Escape, aria) with the solid surface and 4px page blur. */
export function Modal({
  title,
  subtitle,
  onClose,
  width = 560,
  dismissable = true,
  autoFocus = true,
  children
}: {
  title: string
  subtitle?: string
  onClose: () => void
  width?: number
  /** false: only the X button closes it (outside click and Escape are ignored) */
  dismissable?: boolean
  /** false: don't move focus to the first control when the dialog opens */
  autoFocus?: boolean
  children: ReactNode
}): ReactNode {
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        className="flex max-h-[calc(100vh-2rem)] flex-col gap-0 overflow-hidden sm:max-w-[calc(100vw-2rem)]"
        style={{ width }}
        aria-describedby={undefined}
        onOpenAutoFocus={autoFocus ? undefined : (e) => e.preventDefault()}
        onInteractOutside={dismissable ? undefined : (e) => e.preventDefault()}
        onEscapeKeyDown={dismissable ? undefined : (e) => e.preventDefault()}
      >
        <DialogHeader className="shrink-0 flex-row items-baseline gap-2 text-left">
          <DialogTitle className="text-[15px]">{title}</DialogTitle>
          {subtitle ? <DialogDescription className="text-xs">{subtitle}</DialogDescription> : <DialogDescription className="sr-only">{title}</DialogDescription>}
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden">{children}</div>
      </DialogContent>
    </Dialog>
  )
}

/** Confirmation for destructive actions. `typeToConfirm` forces typing the entity name. */
export function ConfirmDialog({
  title,
  confirmLabel,
  danger,
  typeToConfirm,
  busy,
  progress,
  onCancel,
  onConfirm,
  onClose,
  children
}: {
  title: string
  confirmLabel: string
  danger?: boolean
  typeToConfirm?: string
  busy?: boolean
  /** live progress of the running operation */
  progress?: { processed: number; failed: number; total: number | null }
  onCancel?: () => void
  onConfirm: () => void
  onClose: () => void
  children: ReactNode
}): ReactNode {
  const [typed, setTyped] = useState('')
  const ok = !typeToConfirm || typed === typeToConfirm
  return (
    <AlertDialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <AlertDialogContent className="sm:max-w-[480px]">
        <AlertDialogHeader>
          <AlertDialogTitle className="text-[15px]">{title}</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-3 text-[13px] text-foreground">{children}</div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        {typeToConfirm && (
          <Field label={`Type "${typeToConfirm}" to confirm`}>
            <Input autoFocus value={typed} onChange={(e) => setTyped(e.target.value)} className="text-xs" />
          </Field>
        )}
        {busy && progress && (
          <div className="space-y-1.5">
            <Progress value={progress.total ? Math.min(100, ((progress.processed + progress.failed) / progress.total) * 100) : undefined} />
            <div className="text-xs text-muted-foreground">
              {progress.processed} done{progress.failed > 0 ? `, ${progress.failed} failed` : ''}
              {progress.total ? ` of ${progress.total}` : ''}
            </div>
          </div>
        )}
        <AlertDialogFooter>
          {busy && onCancel ? (
            <Button variant="outline" onClick={onCancel}>
              Cancel operation
            </Button>
          ) : (
            <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
          )}
          <Button variant={danger ? 'destructive' : 'default'} disabled={!ok || busy} onClick={onConfirm}>
            {busy && <Spinner className="size-3.5" />}
            {busy ? 'Working…' : confirmLabel}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
