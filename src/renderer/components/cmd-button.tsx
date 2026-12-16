import type { ButtonHTMLAttributes, ReactNode } from 'react'
import type { Send } from 'lucide-react'
import { Spinner } from '@renderer/components/ui/spinner'
import { cn } from '@renderer/lib/utils'

/** Flat command-bar button, as on the portal blades: azure icon, plain label. */
export function CmdBtn({
  icon: Icon,
  children,
  danger,
  busy,
  ...rest
}: {
  icon: typeof Send
  children: ReactNode
  danger?: boolean
  /** replaces the icon with a spinner while the action runs */
  busy?: boolean
} & ButtonHTMLAttributes<HTMLButtonElement>): ReactNode {
  return (
    <button
      className={cn(
        'squircle no-drag flex h-8 items-center gap-1.5 px-2.5 text-fg transition-[color,background-color,transform] duration-100 hover:bg-[var(--glass-hover)] active:scale-[0.97] disabled:opacity-40 disabled:hover:bg-transparent',
        danger && 'text-danger'
      )}
      {...rest}
    >
      {busy ? (
        <Spinner className={cn('size-[15px]', !danger && 'text-azure')} />
      ) : (
        <Icon size={15} strokeWidth={1.6} className={cn(!danger && 'text-azure')} />
      )}
      {children}
    </button>
  )
}
