import { describe, expect, it } from 'vitest'
import { appError, toAppError } from './errors'

describe('toAppError', () => {
  it('passes typed app errors through', () => {
    expect(toAppError(appError('x', 'boom', true))).toEqual({ code: 'x', message: 'boom', retryable: true })
  })

  it('explains missing RBAC roles', () => {
    const err = toAppError({ name: 'UnauthorizedError', message: 'denied' })
    expect(err.code).toBe('unauthorized')
    expect(err.message).toContain('Data Receiver')
    expect(err.message).toContain('Reader')
    expect(err.retryable).toBe(false)
  })

  it('maps expired sign-in to auth-required', () => {
    expect(toAppError({ name: 'AuthenticationRequiredError', message: 'x' }).code).toBe('auth-required')
  })

  it('maps timeouts as retryable', () => {
    expect(toAppError({ code: 'ServiceTimeout', message: 't' })).toMatchObject({ code: 'timeout', retryable: true })
  })

  it('never leaks a shared access key', () => {
    const err = toAppError({ name: 'Error', message: 'bad Endpoint=sb://x/;SharedAccessKeyName=r;SharedAccessKey=SECRET123abc= failed' })
    expect(err.message).not.toContain('SECRET123')
    expect(err.message).toContain('SharedAccessKey=***')
  })

  it('handles non-error values', () => {
    expect(toAppError(undefined).code).toBe('unknown')
    expect(toAppError('str').code).toBe('unknown')
  })
})
