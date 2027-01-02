import { beforeEach, describe, expect, it, vi } from 'vitest'
import { clearLocalPersonalData, deleteAccount, exportMyData } from './account'
import { DIETARY_PROFILE_STORAGE_KEY, useDietaryProfileStore } from '../stores/dietary-profile'
import { useListsStore } from '../stores/lists'
import { PHONE_SCANS_STORAGE_KEY, usePhoneScansStore } from '../stores/phone-scans'

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  signOut: vi.fn(),
  invoke: vi.fn(),
  query: vi.fn(),
}))

vi.mock('./supabase', () => ({
  supabase: {
    auth: { getSession: mocks.getSession, signOut: mocks.signOut },
    functions: { invoke: mocks.invoke },
    from: (table: string) => {
      const q = {
        select: () => q,
        eq: () => q,
        in: () => q,
        order: () => q,
        maybeSingle: () => q,
        then: (ok: (v: unknown) => unknown) => Promise.resolve(mocks.query(table)).then(ok),
      }
      return q
    },
  },
  isSupabaseConfigured: true,
}))

const SESSION = {
  data: { session: { user: { id: 'user-1', email: 'marc@example.com' } } },
}
const NO_SESSION = { data: { session: null } }

beforeEach(() => {
  vi.clearAllMocks()
  useDietaryProfileStore.getState().reset()
  useListsStore.getState().clearLists()
  usePhoneScansStore.getState().clearScans()
  localStorage.clear()
  mocks.query.mockReturnValue({ data: null, error: null })
  mocks.signOut.mockResolvedValue({ error: null })
})

describe('clearLocalPersonalData', () => {
  it('removes the persisted dietary profile', () => {
    localStorage.setItem(DIETARY_PROFILE_STORAGE_KEY, '{"state":{"allergies":[]}}')
    clearLocalPersonalData()
    expect(localStorage.getItem(DIETARY_PROFILE_STORAGE_KEY)).toBeNull()
  })

  it('clears the copy in memory too, so it cannot be written back', () => {
    useDietaryProfileStore.getState().toggleAllergy('en:milk')
    clearLocalPersonalData()
    expect(useDietaryProfileStore.getState().allergies).toEqual([])
  })

  it('clears the scans and lists on this phone', () => {
    useListsStore.getState().addList('Weekly shop')
    usePhoneScansStore.setState({
      scans: [{ id: 'a', barcode: '1', scannedAt: '2027-01-01T10:00:00Z', score: 1, product: null }],
    })
    clearLocalPersonalData()
    expect(useListsStore.getState().lists).toEqual([])
    expect(usePhoneScansStore.getState().scans).toEqual([])
    expect(localStorage.getItem(PHONE_SCANS_STORAGE_KEY)).toBeNull()
  })
})

describe('deleteAccount', () => {
  it('refuses when there is no session', async () => {
    mocks.getSession.mockResolvedValue(NO_SESSION)
    const result = await deleteAccount()
    expect(result).toEqual({ ok: false, message: 'You are not signed in.' })
    expect(mocks.invoke).not.toHaveBeenCalled()
  })

  it('calls the edge function with no body — the server derives the user from the token', async () => {
    mocks.getSession.mockResolvedValue(SESSION)
    mocks.invoke.mockResolvedValue({ data: { ok: true }, error: null })

    await deleteAccount()

    expect(mocks.invoke).toHaveBeenCalledWith('delete-account', { method: 'POST' })
    const [, options] = mocks.invoke.mock.calls[0]
    // A user id in the payload would mean the client picks the victim.
    expect(JSON.stringify(options)).not.toContain('user-1')
  })

  it('clears local personal data and signs out on success', async () => {
    localStorage.setItem(DIETARY_PROFILE_STORAGE_KEY, '{"state":{"allergies":["en:milk"]}}')
    mocks.getSession.mockResolvedValue(SESSION)
    mocks.invoke.mockResolvedValue({ data: { ok: true }, error: null })

    const result = await deleteAccount()

    expect(result.ok).toBe(true)
    expect(localStorage.getItem(DIETARY_PROFILE_STORAGE_KEY)).toBeNull()
    expect(mocks.signOut).toHaveBeenCalled()
  })

  it('KEEPS local data when the server deletion fails', async () => {
    // Wiping the profile after a failed delete would destroy the user's
    // allergy settings while their account still exists — data loss on an
    // error path, and for allergy data that is a safety problem.
    const stored = '{"state":{"allergies":["en:peanuts"]}}'
    localStorage.setItem(DIETARY_PROFILE_STORAGE_KEY, stored)
    mocks.getSession.mockResolvedValue(SESSION)
    mocks.invoke.mockResolvedValue({ data: null, error: { message: 'boom' } })

    const result = await deleteAccount()

    expect(result.ok).toBe(false)
    expect(localStorage.getItem(DIETARY_PROFILE_STORAGE_KEY)).toBe(stored)
    expect(mocks.signOut).not.toHaveBeenCalled()
  })

  it('leaves another account\'s profile alone on a shared phone', async () => {
    useDietaryProfileStore.setState({
      allergies: [{ tag: 'en:milk', severity: 'severe' }],
      sync: { ownerId: 'user-2', dirty: false, baseUpdatedAt: null },
    })
    mocks.getSession.mockResolvedValue(SESSION)
    mocks.invoke.mockResolvedValue({ data: { ok: true }, error: null })
    expect((await deleteAccount()).ok).toBe(true)
    expect(useDietaryProfileStore.getState().allergies).toHaveLength(1)
  })

  it('surfaces a usable message when the network throws', async () => {
    mocks.getSession.mockResolvedValue(SESSION)
    mocks.invoke.mockRejectedValue(new Error('offline'))

    const result = await deleteAccount()

    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.message).toMatch(/connection/i)
  })
})

describe('exportMyData', () => {
  it('refuses when there is no session', async () => {
    mocks.getSession.mockResolvedValue(NO_SESSION)
    const result = await exportMyData()
    expect(result.ok).toBe(false)
  })

  it('includes the phone copy when nothing is saved to the account', async () => {
    useDietaryProfileStore.getState().toggleAllergy('en:milk')
    mocks.getSession.mockResolvedValue(SESSION)
    const result = await exportMyData()
    expect(result.ok && result.data.dietaryProfile).toBeNull()
    expect(result.ok && result.data.dietaryProfileOnThisDevice).toMatchObject({
      allergies: [{ tag: 'en:milk', severity: 'moderate' }],
    })
  })

  it('includes the scans and lists that are only on this phone', async () => {
    useListsStore.getState().addList('Weekly shop')
    usePhoneScansStore.setState({
      scans: [{ id: 'a', barcode: '123', scannedAt: '2027-01-01T10:00:00Z', score: 1, product: null }],
    })
    mocks.getSession.mockResolvedValue(SESSION)
    const result = await exportMyData()
    expect(result.ok && result.data.listsOnThisDevice).toHaveLength(1)
    expect(result.ok && result.data.scansOnThisDevice).toMatchObject([{ barcode: '123' }])
  })

  it('leaves out a phone copy that belongs to someone else', async () => {
    useDietaryProfileStore.setState({
      allergies: [{ tag: 'en:milk', severity: 'severe' }],
      sync: { ownerId: 'user-2', dirty: false, baseUpdatedAt: null },
    })
    mocks.getSession.mockResolvedValue(SESSION)
    const result = await exportMyData()
    expect(result.ok && result.data.dietaryProfileOnThisDevice).toBeNull()
  })

  it('fails rather than exporting a gap when a query fails', async () => {
    mocks.getSession.mockResolvedValue(SESSION)
    mocks.query.mockImplementation((table: string) =>
      table === 'dietary_profiles' ? { data: null, error: { message: 'x' } } : { data: null, error: null },
    )
    expect((await exportMyData()).ok).toBe(false)
  })
})
