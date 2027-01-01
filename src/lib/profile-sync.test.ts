/**
 * Dietary profile saving — safety tests.
 *
 * Each "phone" is a fresh copy of the app modules with its own storage, all
 * talking to one in-memory account table that behaves like the real one:
 * owner-only access, server-stamped `updated_at`, one row per user, and no row
 * without a consent version.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const server = vi.hoisted(() => {
  interface Row extends Record<string, unknown> {
    user_id: string
    updated_at: string
  }
  const state = {
    rows: new Map<string, Row>(),
    offline: false,
    clock: 0,
    writes: 0,
    /** Runs once, just before the next update is applied. */
    beforeUpdate: null as null | (() => void),
  }
  const stamp = () => `2027-01-01T00:00:00.${String(++state.clock).padStart(6, '0')}+00:00`

  function from() {
    let op: 'select' | 'insert' | 'update' | 'delete' = 'select'
    let payload: Record<string, unknown> = {}
    const filters: Record<string, unknown> = {}
    const run = () => {
      if (state.offline) return { data: null, error: { code: '', message: 'Failed to fetch' } }
      if (op === 'insert') {
        const id = payload.user_id as string
        if (state.rows.has(id)) return { data: null, error: { code: '23505', message: 'dup' } }
        if (!payload.consent_version) return { data: null, error: { code: '23502', message: 'null' } }
        const row = { ...payload, user_id: id, updated_at: stamp() }
        state.rows.set(id, row)
        state.writes++
        return { data: row, error: null }
      }
      if (op === 'update' && state.beforeUpdate) {
        const hook = state.beforeUpdate
        state.beforeUpdate = null
        hook()
      }
      const row = state.rows.get(filters.user_id as string)
      if (!row || (filters.updated_at && filters.updated_at !== row.updated_at)) {
        return { data: null, error: null }
      }
      if (op === 'delete') {
        state.rows.delete(row.user_id)
        return { data: null, error: null }
      }
      if (op === 'update') {
        Object.assign(row, payload, { updated_at: stamp() })
        state.writes++
      }
      return { data: structuredClone(row), error: null }
    }
    const q = {
      select: () => q,
      insert: (p: Record<string, unknown>) => ((op = 'insert'), (payload = p), q),
      update: (p: Record<string, unknown>) => ((op = 'update'), (payload = p), q),
      delete: () => ((op = 'delete'), q),
      eq: (k: string, v: unknown) => ((filters[k] = v), q),
      abortSignal: () => q,
      maybeSingle: async () => run(),
      single: async () => run(),
      then: (ok: (v: unknown) => unknown, bad: (e: unknown) => unknown) =>
        Promise.resolve().then(run).then(ok, bad),
    }
    return q
  }
  return { state, stamp, client: { from } }
})

vi.mock('./supabase', () => ({ supabase: server.client, isSupabaseConfigured: true }))

const ANNA = 'user-anna'
const BEN = 'user-ben'
const KEY = 'foodbuddy-dietary-profile'

/** Launches the app on a phone whose storage holds `disk`. */
async function launch(disk: string | null = null) {
  localStorage.clear()
  if (disk !== null) localStorage.setItem(KEY, disk)
  vi.resetModules()
  const store = (await import('../stores/dietary-profile')).useDietaryProfileStore
  const sync = await import('./profile-sync')
  await new Promise((r) => setTimeout(r, 0))
  return {
    sync,
    get: () => store.getState(),
    tags: () => store.getState().allergies.map((a) => a.tag).sort(),
    status: () => sync.useProfileSyncStore.getState().status,
    notice: () => sync.useProfileSyncStore.getState().notice,
    signIn: async (id: string) => {
      sync.setActiveUser(id)
      await sync.syncProfile()
    },
    signOut: () => sync.setActiveUser(null),
    disk: () => localStorage.getItem(KEY),
  }
}

const savedTags = (id: string) =>
  ((server.state.rows.get(id)?.allergies as { allergen: string }[]) ?? [])
    .map((a) => a.allergen)
    .sort()

/** A phone signed in as Anna with peanuts saved to her account. */
async function annaWithPeanuts() {
  const phone = await launch()
  phone.get().toggleAllergy('en:peanuts')
  await phone.signIn(ANNA)
  expect(await phone.sync.saveToAccount()).toBe(true)
  return phone
}

beforeEach(() => {
  server.state.rows.clear()
  server.state.offline = false
  server.state.writes = 0
  server.state.beforeUpdate = null
})

describe('consent', () => {
  it('uploads nothing on sign-in or edit until the user agrees', async () => {
    const phone = await launch()
    phone.get().toggleAllergy('en:peanuts')
    await phone.signIn(ANNA)
    phone.get().toggleAllergy('en:milk')
    await phone.sync.syncProfile()

    expect(phone.status()).toBe('off')
    expect(server.state.writes).toBe(0)
    expect(phone.tags()).toEqual(['en:milk', 'en:peanuts'])
  })

  it('records which wording was agreed to', async () => {
    const phone = await annaWithPeanuts()
    expect(server.state.rows.get(ANNA)?.consent_version).toBe(phone.sync.DIETARY_CONSENT_VERSION)
    expect(phone.status()).toBe('saved')
  })

  it('withdrawing deletes the account copy and keeps the phone copy', async () => {
    const phone = await annaWithPeanuts()
    expect(await phone.sync.stopSaving()).toBe(true)

    expect(server.state.rows.size).toBe(0)
    expect(phone.status()).toBe('off')
    expect(phone.tags()).toEqual(['en:peanuts'])
    phone.get().toggleAllergy('en:milk')
    await phone.sync.syncProfile()
    expect(server.state.rows.size).toBe(0)
  })

  it('reports a failed withdrawal instead of pretending it worked', async () => {
    const phone = await annaWithPeanuts()
    server.state.offline = true
    expect(await phone.sync.stopSaving()).toBe(false)
    expect(phone.get().sync.ownerId).toBe(ANNA)
  })

  it('a second phone does not re-upload after consent was withdrawn elsewhere', async () => {
    const phone = await annaWithPeanuts()
    phone.get().toggleAllergy('en:milk')
    server.state.rows.clear() // withdrawn on another phone
    await phone.sync.syncProfile()
    expect(server.state.rows.size).toBe(0)
    expect(phone.status()).toBe('off')
    expect(phone.tags()).toEqual(['en:milk', 'en:peanuts'])
  })

  it('refuses to save a profile that failed to load', async () => {
    const phone = await launch('{"state":{"allergies":')
    await phone.signIn(ANNA)
    expect(await phone.sync.saveToAccount()).toBe(false)
    expect(server.state.rows.size).toBe(0)
  })
})

describe('several phones', () => {
  it('restores the profile after a reinstall', async () => {
    await annaWithPeanuts()
    const fresh = await launch()
    await fresh.signIn(ANNA)
    expect(fresh.get().allergies).toEqual([{ tag: 'en:peanuts', severity: 'moderate' }])
    expect(fresh.status()).toBe('saved')
  })

  it('carries a removal to the other phone instead of bringing it back', async () => {
    const first = await annaWithPeanuts()
    first.get().toggleAllergy('en:milk')
    await first.sync.syncProfile()
    const firstDisk = first.disk()

    const second = await launch()
    await second.signIn(ANNA)
    second.get().toggleAllergy('en:milk')
    await second.sync.syncProfile()

    const firstAgain = await launch(firstDisk)
    await firstAgain.signIn(ANNA)
    expect(firstAgain.tags()).toEqual(['en:peanuts'])
  })

  it('combines offline edits made on both phones and says so', async () => {
    const first = await annaWithPeanuts()
    first.get().toggleAllergy('en:milk') // not synced yet
    const firstDisk = first.disk()

    const second = await launch()
    await second.signIn(ANNA)
    second.get().setAllergySeverity('en:peanuts', 'severe')
    second.get().toggleAllergy('en:fish')
    await second.sync.syncProfile()

    const firstAgain = await launch(firstDisk)
    await firstAgain.signIn(ANNA)
    expect(firstAgain.tags()).toEqual(['en:fish', 'en:milk', 'en:peanuts'])
    expect(firstAgain.get().allergies.find((a) => a.tag === 'en:peanuts')?.severity).toBe('severe')
    expect(savedTags(ANNA)).toEqual(['en:fish', 'en:milk', 'en:peanuts'])
    expect(firstAgain.notice()).toBe('merged')
  })

  it('does not overwrite an allergy another phone adds mid-save', async () => {
    const phone = await annaWithPeanuts()
    phone.get().toggleAllergy('en:milk')
    server.state.beforeUpdate = () => {
      const row = server.state.rows.get(ANNA)!
      row.allergies = [
        { allergen: 'en:peanuts', severity: 'moderate' },
        { allergen: 'en:fish', severity: 'severe' },
      ]
      row.updated_at = server.stamp()
    }
    await phone.sync.syncProfile()
    expect(savedTags(ANNA)).toEqual(['en:fish', 'en:milk', 'en:peanuts'])
    expect(phone.tags()).toEqual(['en:fish', 'en:milk', 'en:peanuts'])
  })

  it('saves an edit made while a save was in flight', async () => {
    const phone = await annaWithPeanuts()
    phone.get().toggleAllergy('en:milk')
    server.state.beforeUpdate = () => phone.get().toggleAllergy('en:fish')
    await phone.sync.syncProfile()
    expect(savedTags(ANNA)).toEqual(['en:fish', 'en:milk', 'en:peanuts'])
    expect(phone.get().sync.dirty).toBe(false)
  })
})

describe('offline and failures', () => {
  it('keeps edits, across a restart, and saves them later', async () => {
    const phone = await annaWithPeanuts()
    server.state.offline = true
    phone.get().toggleAllergy('en:milk')
    await phone.sync.syncProfile()
    expect(phone.status()).toBe('error')
    expect(phone.tags()).toEqual(['en:milk', 'en:peanuts'])

    const restarted = await launch(phone.disk())
    server.state.offline = false
    await restarted.signIn(ANNA)
    expect(savedTags(ANNA)).toEqual(['en:milk', 'en:peanuts'])
    expect(restarted.status()).toBe('saved')
  })

  it('treats an unreadable account copy as a failure, not as no allergies', async () => {
    await annaWithPeanuts()
    server.state.rows.get(ANNA)!.allergies = [{ severity: 'severe' }]
    const fresh = await launch()
    await fresh.signIn(ANNA)
    expect(fresh.status()).toBe('error')
    expect(fresh.sync.useProfileSyncStore.getState().confirmedFor).toBeNull()
  })

  it('recovers a damaged phone profile from the account', async () => {
    await annaWithPeanuts()
    const phone = await launch('{"state":{"allergies":')
    expect(phone.get().hydration).toBe('failed')
    await phone.signIn(ANNA)
    expect(phone.tags()).toEqual(['en:peanuts'])
    expect(phone.get().hydration).toBe('ready')
  })
})

describe('shared phones', () => {
  it('never uploads one person’s allergies to another account', async () => {
    const phone = await annaWithPeanuts()
    phone.signOut()
    await phone.signIn(BEN)
    expect(phone.status()).toBe('other-owner')
    expect(await phone.sync.saveToAccount()).toBe(false)
    expect(server.state.rows.has(BEN)).toBe(false)
    expect(phone.tags()).toEqual(['en:peanuts'])

    await phone.sync.resolveOtherOwner('fresh')
    expect(phone.tags()).toEqual([])
    expect(phone.status()).toBe('off')
    expect(savedTags(ANNA)).toEqual(['en:peanuts'])
  })

  it('swaps to the signed-in user’s own saved profile and says so', async () => {
    const bens = await launch()
    bens.get().toggleAllergy('en:fish')
    await bens.signIn(BEN)
    await bens.sync.saveToAccount()

    const phone = await annaWithPeanuts()
    phone.signOut()
    await phone.signIn(BEN)
    expect(phone.tags()).toEqual(['en:fish'])
    expect(phone.notice()).toBe('switched')
    expect(savedTags(ANNA)).toEqual(['en:peanuts'])
    expect(savedTags(BEN)).toEqual(['en:fish'])
  })

  it('asks before dropping the previous person’s unsaved edits', async () => {
    const bens = await launch()
    bens.get().toggleAllergy('en:fish')
    await bens.signIn(BEN)
    await bens.sync.saveToAccount()

    const phone = await annaWithPeanuts()
    phone.get().toggleAllergy('en:milk')
    phone.signOut()
    await phone.signIn(BEN)
    expect(phone.status()).toBe('other-owner')
    expect(phone.tags()).toEqual(['en:milk', 'en:peanuts'])
  })

  it('a removal made while signed out cannot delete the owner’s allergy', async () => {
    const phone = await annaWithPeanuts()
    phone.signOut()
    phone.get().toggleAllergy('en:peanuts')
    await phone.signIn(ANNA)
    expect(phone.tags()).toEqual(['en:peanuts'])
    expect(savedTags(ANNA)).toEqual(['en:peanuts'])
  })
})

describe('signing out', () => {
  it('saves pending edits first', async () => {
    const phone = await annaWithPeanuts()
    phone.get().toggleAllergy('en:milk')
    await phone.sync.flushProfile()
    expect(savedTags(ANNA)).toEqual(['en:milk', 'en:peanuts'])
  })

  it('does not hang when the server never answers', async () => {
    const phone = await annaWithPeanuts()
    phone.get().toggleAllergy('en:milk')
    server.state.offline = true
    await phone.sync.flushProfile(50)
    expect(phone.get().sync.dirty).toBe(true)
  })
})

describe('mergeProfiles', () => {
  it('keeps the stricter severity whichever side it is on', async () => {
    const { mergeProfiles } = await import('./profile-sync')
    const base = { intolerances: [], dietPatterns: [], customAvoid: [] }
    const mild = { ...base, allergies: [{ tag: 'en:milk', severity: 'mild' as const }] }
    const severe = { ...base, allergies: [{ tag: 'en:milk', severity: 'severe' as const }] }
    expect(mergeProfiles(mild, severe).allergies).toEqual(severe.allergies)
    expect(mergeProfiles(severe, mild).allergies).toEqual(severe.allergies)
  })

  it('joins lists without duplicates, ignoring case in the avoid list', async () => {
    const { mergeProfiles } = await import('./profile-sync')
    const a = { allergies: [], intolerances: ['lactose'], dietPatterns: ['vegan'], customAvoid: ['Palm oil'] }
    const b = { allergies: [], intolerances: ['lactose'], dietPatterns: ['halal'], customAvoid: ['palm oil', 'MSG'] }
    expect(mergeProfiles(a, b)).toEqual({
      allergies: [],
      intolerances: ['lactose'],
      dietPatterns: ['vegan', 'halal'],
      customAvoid: ['Palm oil', 'MSG'],
    })
  })
})
