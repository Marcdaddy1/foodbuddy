import { beforeEach, describe, expect, it, vi } from 'vitest'
import { authErrorMessage } from './auth-errors'
import { completeAuthLink, resetPasswordLink } from './auth-links'

const mocks = vi.hoisted(() => ({ exchange: vi.fn() }))
vi.mock('./supabase', () => ({
  supabase: { auth: { exchangeCodeForSession: mocks.exchange } },
  isSupabaseConfigured: true,
}))

const LINK = 'com.aegeanpulse.foodscanner://'

beforeEach(() => {
  vi.clearAllMocks()
  mocks.exchange.mockResolvedValue({ error: null })
})

describe('completeAuthLink', () => {
  it('signs in, and sends a reset link to the new password screen', async () => {
    expect(await completeAuthLink(`${LINK}auth?code=abc`)).toBe('signed-in')
    expect(mocks.exchange).toHaveBeenCalledWith('abc')
    expect(await completeAuthLink(`${LINK}reset-password?code=abc#`)).toBe('reset-password')
  })

  it('ignores other links, and a Google page the user closed', async () => {
    expect(await completeAuthLink('https://example.com/?code=abc')).toBe('ignored')
    expect(await completeAuthLink(`${LINK}auth?error=access_denied`)).toBe('ignored')
    expect(mocks.exchange).not.toHaveBeenCalled()
  })

  it('reports an expired, used or unreachable link', async () => {
    expect(await completeAuthLink(`${LINK}auth?error=access_denied&error_code=otp_expired`)).toBe('failed')
    mocks.exchange.mockResolvedValue({ error: { message: 'x' } })
    expect(await completeAuthLink(`${LINK}auth?code=abc`)).toBe('failed')
    mocks.exchange.mockRejectedValue(new Error('offline'))
    expect(await completeAuthLink(`${LINK}auth?code=abc`)).toBe('failed')
  })

  it('uses the website for resets in a browser', () => {
    expect(resetPasswordLink()).toBe(`${window.location.origin}/reset-password`)
  })
})

describe('authErrorMessage', () => {
  it('explains, and never shows the server text', () => {
    expect(authErrorMessage({ code: 'invalid_credentials', message: 'Invalid login credentials' })).toMatch(/don't match/)
    expect(authErrorMessage({ name: 'AuthRetryableFetchError', status: 0 })).toMatch(/connection/)
    expect(authErrorMessage({ code: 'brand_new', message: 'pq: duplicate key' })).not.toMatch(/pq:/)
  })
})
