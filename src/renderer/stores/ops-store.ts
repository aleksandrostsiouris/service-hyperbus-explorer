import { create } from 'zustand'
import type { OperationProgress } from '@renderer/lib/types'

interface OpsState {
  progress: Record<string, OperationProgress>
  update: (p: OperationProgress) => void
  forget: (operationId: string) => void
}

export const useOps = create<OpsState>((set) => ({
  progress: {},
  update: (p) => set((s) => ({ progress: { ...s.progress, [p.operationId]: p } })),
  forget: (operationId) =>
    set((s) => {
      const { [operationId]: _gone, ...rest } = s.progress
      return { progress: rest }
    })
}))
