import type { AppError } from '@shared/types'

export class AppException extends Error {
  constructor(readonly detail: AppError) {
    super(detail.message)
  }
}

export function appError(code: string, message: string, retryable: boolean): AppException {
  return new AppException({ code, message, retryable })
}

/** Map any thrown value to the typed AppError that crosses IPC. Never includes secrets or bodies. */
export function toAppError(err: unknown): AppError {
  if (err instanceof AppException) return err.detail
  if (err && typeof err === 'object') {
    const e = err as { name?: string; code?: string; message?: string; retryable?: boolean; statusCode?: number }
    const code = e.code ?? e.name ?? 'unknown'
    if (code === 'UnauthorizedError' || e.statusCode === 401 || e.statusCode === 403) {
      return {
        code: 'unauthorized',
        message:
          'Access denied. Your account needs "Azure Service Bus Data Receiver" and/or "Data Sender" for messages, and "Reader" (or higher) on the namespace to list entities.',
        retryable: false
      }
    }
    if (code === 'AuthenticationRequiredError' || code === 'CredentialUnavailableError' || code === 'AuthenticationError') {
      return {
        code: 'auth-required',
        message: 'Your Microsoft sign-in is missing or expired. Sign in again from Add connection.',
        retryable: false
      }
    }
    if (code === 'MessagingEntityNotFoundError') return { code: 'not-found', message: 'The entity no longer exists.', retryable: false }
    if (code === 'ServiceTimeout' || code === 'OperationTimeoutError') {
      return { code: 'timeout', message: 'The operation timed out.', retryable: true }
    }
    if (e.name === 'ZodError') return { code: 'invalid-request', message: 'Invalid request.', retryable: false }
    return { code: String(code), message: sanitize(e.message ?? 'Unexpected error'), retryable: e.retryable ?? false }
  }
  return { code: 'unknown', message: 'Unexpected error', retryable: false }
}

/** Strip anything that looks like a key from error text. */
function sanitize(message: string): string {
  return message.replace(/SharedAccessKey=[^;\s]+/gi, 'SharedAccessKey=***').slice(0, 400)
}
