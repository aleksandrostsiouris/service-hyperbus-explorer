import type { ComponentProps, HTMLAttributes, ReactNode } from 'react'
import { Badge as ShadcnBadge } from '@renderer/components/ui/badge'
import { Button as ShadcnButton } from '@renderer/components/ui/button'
import { Spinner } from '@renderer/components/ui/spinner'
import { cn } from '@renderer/lib/utils'

/**
 * App-level adapters over shadcn/ui. They keep the call sites small and apply the portal look:
 * liquid-glass secondary buttons ("ctl"), Azure primary, portal-red danger.
 */

type Variant = 'primary' | 'ghost' | 'danger' | 'glass'

const VARIANT = {
  primary: 'default',
  ghost: 'ghost',
  danger: 'destructive',
  glass: 'outline'
} as const

const SIZE = { sm: 'xs', md: 'sm', icon: 'icon-sm' } as const

export function Button({
  variant = 'glass',
  size = 'md',
  className,
  loading,
  children,
  disabled,
  ...rest
}: Omit<ComponentProps<typeof ShadcnButton>, 'variant' | 'size'> & {
  variant?: Variant
  size?: keyof typeof SIZE
  /** shows a spinner and disables the button while an action is pending */
  loading?: boolean
}): ReactNode {
  return (
    <ShadcnButton
      variant={VARIANT[variant]}
      size={SIZE[size]}
      className={cn(
        'no-drag active:scale-[0.97]',
        // shadcn defaults to 14px; the app's text is 13px
        size === 'md' && 'text-[13px]',
        variant === 'glass' && 'ctl border-0 bg-transparent text-foreground shadow-none hover:bg-transparent hover:brightness-95 dark:bg-transparent dark:hover:bg-transparent dark:hover:brightness-125',
        variant === 'primary' && 'shadow-[inset_0_1px_0_rgb(255_255_255/0.3)]',
        className
      )}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading && <Spinner className="size-3.5" />}
      {children}
    </ShadcnButton>
  )
}

export function Badge({
  tone = 'neutral',
  className,
  ...rest
}: Omit<ComponentProps<typeof ShadcnBadge>, 'variant'> & { tone?: 'neutral' | 'azure' | 'danger' }): ReactNode {
  const tones = {
    neutral: 'bg-black/[0.06] text-muted-foreground dark:bg-white/10',
    azure: 'bg-azure/15 text-azure',
    danger: 'bg-[var(--danger-bg)] text-danger'
  }
  return <ShadcnBadge variant="secondary" className={cn('rounded-lg border-0 px-1.5 py-0 text-[11px] leading-[18px] tabular-nums', tones[tone], className)} {...rest} />
}

export function Kbd({ children }: { children: ReactNode }): ReactNode {
  return (
    <kbd className="rounded-lg px-1.5 font-sans text-[10px] leading-[16px] text-muted-foreground shadow-[inset_0_0_0_1px_var(--glass-line)]">
      {children}
    </kbd>
  )
}

/** Fluent-style info/error bar used by the portal. */
export function MessageBar({
  tone = 'info',
  icon,
  children,
  action
}: {
  tone?: 'info' | 'error'
  icon: ReactNode
  children: ReactNode
  action?: ReactNode
} & HTMLAttributes<HTMLDivElement>): ReactNode {
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={cn(
        'flex animate-in items-center gap-2 rounded-xl border px-3 py-2 text-xs duration-200 fade-in slide-in-from-top-1',
        tone === 'info' ? 'border-[var(--info-line)] bg-[var(--info-bg)]' : 'border-danger/30 bg-[var(--danger-bg)]'
      )}
    >
      <span className={tone === 'info' ? 'text-azure' : 'text-danger'}>{icon}</span>
      <div className="min-w-0 flex-1">{children}</div>
      {action}
    </div>
  )
}
