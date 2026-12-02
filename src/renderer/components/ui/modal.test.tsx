// @vitest-environment happy-dom
import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ConfirmDialog } from './modal'

afterEach(cleanup)

describe('ConfirmDialog', () => {
  it('keeps the destructive action disabled until the entity name is typed', async () => {
    const onConfirm = vi.fn()
    render(
      <ConfirmDialog title="Purge messages" confirmLabel="Purge all" danger typeToConfirm="orders" onConfirm={onConfirm} onClose={() => undefined}>
        <p>This cannot be undone.</p>
      </ConfirmDialog>
    )
    const confirm = screen.getByRole('button', { name: 'Purge all' })
    expect(confirm).toBeDisabled()

    await userEvent.type(screen.getByRole('textbox'), 'order')
    expect(confirm).toBeDisabled()

    await userEvent.type(screen.getByRole('textbox'), 's')
    expect(confirm).toBeEnabled()
    await userEvent.click(confirm)
    expect(onConfirm).toHaveBeenCalledOnce()
  })

  it('shows progress and a cancel-operation button while busy', () => {
    const onCancel = vi.fn()
    render(
      <ConfirmDialog title="Delete" confirmLabel="Delete 5" busy progress={{ processed: 2, failed: 1, total: 5 }} onCancel={onCancel} onConfirm={() => undefined} onClose={() => undefined}>
        <p>Deleting</p>
      </ConfirmDialog>
    )
    expect(screen.getByText(/2 done, 1 failed of 5/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Cancel operation' })).toBeInTheDocument()
  })
})
