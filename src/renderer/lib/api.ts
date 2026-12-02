import type { IpcChannel, IpcRequest, IpcResponses } from '@shared/ipc'
import type { AppError } from '@shared/types'

export class ApiError extends Error {
  constructor(readonly detail: AppError) {
    super(detail.message)
  }
}

/** Typed wrapper around the preload bridge. Throws ApiError on failure so TanStack Query can handle it. */
export async function call<C extends IpcChannel>(channel: C, request: IpcRequest<C>): Promise<IpcResponses[C]> {
  const res = await window.api.invoke(channel, request)
  if (!res.ok) throw new ApiError(res.error)
  return res.data
}
