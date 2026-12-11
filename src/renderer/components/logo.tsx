import type { ReactNode } from 'react'

/** The app mark. Keep in sync with build/icon.svg, the source for the installer and window icons. */
export function Logo({ className }: { className?: string }): ReactNode {
  return (
    <svg viewBox="-88 -88 176 176" className={className} aria-hidden="true">
      <path d="M0 -84 L84 0 L0 84 L-84 0 Z" fill="#AA8BD8" />
      <path d="M0 -84 L63 -21 L63 21 L0 84 L-63 21 L-63 -21 Z" fill="#744BB8" />
      <path d="M0 -63 L63 0 L0 63 L-63 0 Z" fill="#4E2A9E" />
      <path d="M0 -42 L42 0 L0 42 L-42 0 Z" fill="#321685" />
      <path d="M-18 -12.5 H18 V12.5 H-18 Z" fill="#FFC933" />
      <path d="M-18 12.5 L0 -1.5 L18 12.5 Z" fill="#F2AE00" />
      <path d="M-18 -12.5 H18 L0 2.5 Z" fill="#FFE08A" />
    </svg>
  )
}
