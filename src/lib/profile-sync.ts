/**
 * Saving the dietary profile to the user's account.
 *
 * PRIVACY (CLAUDE.md hard rule #3): everything here handles health data. It is
 * never logged and never reaches telemetry; errors are reduced to a status.
 *
 * CONSENT: nothing is uploaded until the user explicitly agrees
 * (`saveToAccount`). Withdrawing (`stopSaving`) deletes the account copy. An
 * account row existing IS the consent record; the database refuses one without.
 *
 * SAFETY: an allergy that silently disappears turns an Avoid into a Safe. So:
 *   - the phone's copy is always used for verdicts, online or not;
 *   - when both copies changed, they are combined and the stricter severity
 *     wins. An allergy removed on one device can come back; one added never
 *     goes missing;
 *   - a profile belonging to someone else is never mixed in or dropped quietly.
 */
import { create } from 'zustand'
import { supabase } from './supabase'
import type { Json } from './database.types'
import {
  pickProfile,
  useDietaryProfileStore,
  type AllergyEntry,
  type AllergySeverity,
  type VerdictInput,
} from '../stores/dietary-profile'

/** Bump when the consent wording in ProfileSyncCard changes meaning. */
export const DIETARY_CONSENT_VERSION = '2027-01-01'

const REQUEST_TIMEOUT_MS = 10_000
const MAX_ATTEMPTS = 4

/* ---------------------------------------------------------------------------
 * Status
 * ------------------------------------------------------------------------- */

export type ProfileSyncStatus =
  /** No account involved. */
  | 'signed-out'
  /** Asking the account what it has. */
  | 'checking'
  /** Signed in, but the user has not agreed to save. */
  | 'off'
  | 'saving'
  | 'saved'
  /** The account could not be reached. Edits are kept and retried. */
  | 'error'
  /** The profile on this phone came from a different account. */
  | 'other-owner'

export type ProfileSyncNotice = 'merged' | 'switched' | null

interface ProfileSyncState {
  status: ProfileSyncStatus
  /** Signed-in user, or null. */
  userId: string | null
  /** User whose saved profile has been checked since they signed in. */
  confirmedFor: string | null
  notice: ProfileSyncNotice
  dismissNotice: () => void
}

export const useProfileSyncStore = create<ProfileSyncState>()((set) => ({
  status: 'signed-out',
  userId: null,
  confirmedFor: null,
  notice: null,
  dismissNotice: () => set({ notice: null }),
}))

const setStatus = (patch: Partial<ProfileSyncState>) => useProfileSyncStore.setState(patch)
const isActive = (userId: string) => useProfileSyncStore.getState().userId === userId

/* ---------------------------------------------------------------------------
 * Pure helpers
 * ------------------------------------------------------------------------- */

const SEVERITY_RANK: Record<AllergySeverity, number> = { mild: 0, moderate: 1, severe: 2 }

export function isEmptyProfile(p: VerdictInput): boolean {
  return (
    p.allergies.length + p.intolerances.length + p.dietPatterns.length + p.customAvoid.length === 0
  )
}

/** Combines two profiles. Keeps everything; the stricter severity wins. */
export function mergeProfiles(a: VerdictInput, b: VerdictInput): VerdictInput {
  const allergies = new Map<string, AllergyEntry>()
  for (const entry of [...a.allergies, ...b.allergies]) {
    const seen = allergies.get(entry.tag)
    if (!seen || SEVERITY_RANK[entry.severity] > SEVERITY_RANK[seen.severity]) {
      allergies.set(entry.tag, { tag: entry.tag, severity: entry.severity })
    }
  }
  const avoid = new Map<string, string>()
  for (const term of [...a.customAvoid, ...b.customAvoid]) {
    const key = term.trim().toLowerCase()
    if (key && !avoid.has(key)) avoid.set(key, term)
  }
  return {
    allergies: [...allergies.values()],
    intolerances: [...new Set([...a.intolerances, ...b.intolerances])],
    dietPatterns: [...new Set([...a.dietPatterns, ...b.dietPatterns])],
    customAvoid: [...avoid.values()],
  }
}

/** Same contents, ignoring order. */
export function sameProfile(a: VerdictInput, b: VerdictInput): boolean {
  const key = (p: VerdictInput) =>
    JSON.stringify([
      p.allergies.map((x) => `${x.tag}|${x.severity}`).sort(),
      [...p.intolerances].sort(),
      [...p.dietPatterns].sort(),
      p.customAvoid.map((x) => x.toLowerCase()).sort(),
    ])
  return key(a) === key(b)
}

/* ---------------------------------------------------------------------------
 * Account row
 * ------------------------------------------------------------------------- */

interface RemoteProfile {
  profile: VerdictInput
  updatedAt: string
}

function toRow(p: VerdictInput) {
  return {
    allergies: p.allergies.map((a) => ({ allergen: a.tag, severity: a.severity })) as Json,
    intolerances: p.intolerances,
    diet_patterns: p.dietPatterns,
    custom_avoid_list: p.customAvoid,
  }
}

/**
 * Throws on anything unreadable. Skipping a bad entry would drop an allergy
 * without telling anyone; failing leaves the phone's copy in charge.
 */
function readAllergies(raw: Json): AllergyEntry[] {
  if (!Array.isArray(raw)) throw new Error('unreadable profile')
  return raw.map((entry) => {
    const e = entry as { allergen?: unknown; severity?: unknown } | null
    if (typeof e?.allergen !== 'string' || !e.allergen) throw new Error('unreadable profile')
    const severity = e.severity as AllergySeverity
    // An unrecognised severity is treated as the strictest one.
    return { tag: e.allergen, severity: severity in SEVERITY_RANK ? severity : 'severe' }
  })
}

const COLUMNS = 'allergies, intolerances, diet_patterns, custom_avoid_list, updated_at'

function client() {
  if (!supabase) throw new Error('not configured')
  return supabase
}

async function fetchRemote(userId: string): Promise<RemoteProfile | null> {
  const { data, error } = await client()
    .from('dietary_profiles')
    .select(COLUMNS)
    .eq('user_id', userId)
    .abortSignal(AbortSignal.timeout(REQUEST_TIMEOUT_MS))
    .maybeSingle()
  if (error) throw new Error('could not read the saved profile')
  if (!data) return null
  return {
    profile: {
      allergies: readAllergies(data.allergies),
      intolerances: data.intolerances,
      dietPatterns: data.diet_patterns,
      customAvoid: data.custom_avoid_list,
    },
    updatedAt: data.updated_at,
  }
}

/** Updates only if nobody else has since `baseUpdatedAt`. Null = someone did. */
async function updateRemote(
  userId: string,
  profile: VerdictInput,
  baseUpdatedAt: string,
): Promise<string | null> {
  const { data, error } = await client()
    .from('dietary_profiles')
    .update(toRow(profile))
    .eq('user_id', userId)
    .eq('updated_at', baseUpdatedAt)
    .select('updated_at')
    .abortSignal(AbortSignal.timeout(REQUEST_TIMEOUT_MS))
    .maybeSingle()
  if (error) throw new Error('could not save the profile')
  return data?.updated_at ?? null
}

/* ---------------------------------------------------------------------------
 * Engine
 * ------------------------------------------------------------------------- */

const local = () => useDietaryProfileStore.getState()

/** One pass. Returns true when phone and account agree (or nothing to do). */
async function reconcile(userId: string): Promise<boolean> {
  const remote = await fetchRemote(userId)
  if (!isActive(userId)) return true

  const s = local()
  const mine = pickProfile(s)
  const { ownerId, dirty, baseUpdatedAt } = s.sync
  const belongsToSomeoneElse = ownerId !== null && ownerId !== userId

  if (
    belongsToSomeoneElse &&
    !isEmptyProfile(mine) &&
    (dirty || !remote || isEmptyProfile(remote.profile))
  ) {
    // Replacing it with nothing would turn every verdict Safe, replacing unsaved
    // edits would lose them, and uploading it could hand one person's health
    // data to another. Only the user knows.
    setStatus({ status: 'other-owner', confirmedFor: userId })
    return true
  }

  if (!remote) {
    // Never agreed, or withdrew on another device. Keep the phone's copy.
    if (ownerId !== null) s.setSync({ ownerId: null, dirty: false, baseUpdatedAt: null })
    setStatus({ status: 'off', confirmedFor: userId })
    return true
  }

  const synced = { ownerId: userId, dirty: false, baseUpdatedAt: remote.updatedAt }
  const keepMineAsIs = ownerId === userId && dirty && baseUpdatedAt === remote.updatedAt
  const takeTheirs =
    belongsToSomeoneElse || (ownerId === userId && !dirty) || isEmptyProfileUntouched(mine, ownerId)

  if (takeTheirs) {
    const replaced = belongsToSomeoneElse && !isEmptyProfile(mine)
    s.adopt(remote.profile, synced)
    setStatus({
      status: 'saved',
      confirmedFor: userId,
      ...(replaced ? { notice: 'switched' as const } : {}),
    })
    return true
  }

  if (!keepMineAsIs) {
    const merged = mergeProfiles(remote.profile, mine)
    if (sameProfile(merged, remote.profile) && sameProfile(merged, mine)) {
      s.adopt(remote.profile, synced)
      setStatus({ status: 'saved', confirmedFor: userId })
      return true
    }
    s.adopt(merged, { ...synced, dirty: true })
    setStatus({ notice: 'merged' })
  }
  setStatus({ status: 'saving', confirmedFor: userId })

  const revision = local().revision
  const savedAt = await updateRemote(userId, pickProfile(local()), remote.updatedAt)
  if (savedAt === null) return false // changed elsewhere meanwhile: go again
  // Another account may have taken over this phone while the save was in flight.
  if (local().sync.ownerId !== userId) return true
  const editedMeanwhile = local().revision !== revision
  local().setSync({ baseUpdatedAt: savedAt, dirty: editedMeanwhile })
  if (editedMeanwhile) return false
  if (isActive(userId)) setStatus({ status: 'saved' })
  return true
}

/** A phone that never had a profile has nothing to contribute. */
function isEmptyProfileUntouched(mine: VerdictInput, ownerId: string | null): boolean {
  return ownerId === null && isEmptyProfile(mine)
}

let queue: Promise<unknown> = Promise.resolve()

/** Runs account operations one at a time, so none acts on a half-done other. */
function exclusive<T>(job: () => Promise<T>): Promise<T> {
  const result = queue.then(job)
  queue = result.catch(() => undefined)
  return result
}

let running: Promise<void> | null = null
let runAgain = false

/** Brings phone and account into agreement. Safe to call at any time. */
export function syncProfile(): Promise<void> {
  if (running) {
    runAgain = true
    return running
  }
  running = exclusive(async () => {
    do {
      runAgain = false
      const userId = useProfileSyncStore.getState().userId
      if (!userId || !supabase) return
      try {
        let done = false
        for (let i = 0; i < MAX_ATTEMPTS && !done; i++) done = await reconcile(userId)
        if (!done) throw new Error('kept changing')
      } catch {
        // Unsaved edits stay marked and go up on the next attempt.
        if (isActive(userId)) setStatus({ status: 'error' })
      }
    } while (runAgain)
  }).finally(() => {
    running = null
  })
  return running
}

/** Tells the engine who is signed in. Call only once that is actually known. */
export function setActiveUser(userId: string | null): void {
  if (useProfileSyncStore.getState().userId === userId && userId !== null) return

  const { sync, setSync } = local()
  if (sync.ownerId !== null && sync.ownerId !== userId && sync.baseUpdatedAt !== null) {
    // From here on, edits may not be the owner's. Forgetting the base means
    // they get combined with the account copy later instead of replacing it,
    // so nobody else using this phone can remove the owner's allergies.
    setSync({ baseUpdatedAt: null })
  }
  setStatus({
    userId,
    confirmedFor: null,
    notice: null,
    status: userId ? 'checking' : 'signed-out',
  })
  if (userId) void syncProfile()
}

/** Last chance to save before signing out. Never blocks for long. */
export async function flushProfile(maxWaitMs = 4_000): Promise<void> {
  const { sync } = local()
  if (!sync.dirty || sync.ownerId !== useProfileSyncStore.getState().userId) return
  await Promise.race([syncProfile(), new Promise<void>((r) => setTimeout(r, maxWaitMs))])
}

const SAVE_DELAY_MS = 800
const RETRY_DELAY_MS = 30_000

/** Starts saving in the background for the life of the app. Returns a stop fn. */
export function startProfileSync(): () => void {
  if (!supabase) return () => undefined
  let saveTimer: ReturnType<typeof setTimeout> | undefined
  let retryTimer: ReturnType<typeof setTimeout> | undefined

  const {
    data: { subscription },
  } = supabase.auth.onAuthStateChange((_event, session) => {
    const userId = session?.user.id ?? null
    // supabase-js holds its auth lock during this callback; calling the client
    // from inside it deadlocks.
    setTimeout(() => setActiveUser(userId), 0)
  })

  const stopWatchingEdits = useDietaryProfileStore.subscribe((s, prev) => {
    if (s.revision === prev.revision || !s.sync.dirty) return
    clearTimeout(saveTimer)
    saveTimer = setTimeout(() => void syncProfile(), SAVE_DELAY_MS)
  })

  const stopWatchingStatus = useProfileSyncStore.subscribe((s) => {
    if (s.status !== 'error' || retryTimer !== undefined) return
    retryTimer = setTimeout(() => {
      retryTimer = undefined
      void syncProfile()
    }, RETRY_DELAY_MS)
  })

  const onOnline = () => void syncProfile()
  const onVisible = () => {
    if (document.visibilityState === 'visible') void syncProfile()
  }
  window.addEventListener('online', onOnline)
  document.addEventListener('visibilitychange', onVisible)

  return () => {
    clearTimeout(saveTimer)
    clearTimeout(retryTimer)
    subscription.unsubscribe()
    stopWatchingEdits()
    stopWatchingStatus()
    window.removeEventListener('online', onOnline)
    document.removeEventListener('visibilitychange', onVisible)
  }
}

/* ---------------------------------------------------------------------------
 * User choices
 * ------------------------------------------------------------------------- */

/** The user agreed. First and only path that creates an account copy. */
export async function saveToAccount(): Promise<boolean> {
  const { userId, status } = useProfileSyncStore.getState()
  // A profile that failed to load must be reviewed before it is saved.
  if (!userId || status !== 'off' || local().hydration !== 'ready') return false
  const outcome = await exclusive(() => createRemote(userId))
  if (outcome !== 'sync') return outcome === 'saved'
  await syncProfile()
  return useProfileSyncStore.getState().status === 'saved'
}

async function createRemote(userId: string): Promise<'saved' | 'failed' | 'sync'> {
  if (!isActive(userId)) return 'failed'
  setStatus({ status: 'saving' })
  const revision = local().revision
  try {
    const { data, error } = await client()
      .from('dietary_profiles')
      .insert({
        user_id: userId,
        consent_version: DIETARY_CONSENT_VERSION,
        ...toRow(pickProfile(local())),
      })
      .select('updated_at')
      .abortSignal(AbortSignal.timeout(REQUEST_TIMEOUT_MS))
      .single()
    if (!isActive(userId)) return 'failed'
    // 23505: already agreed on another device a moment ago. Sync normally.
    if (error?.code === '23505') return 'sync'
    if (error) throw new Error('could not save the profile')
    const editedMeanwhile = local().revision !== revision
    local().setSync({ ownerId: userId, dirty: editedMeanwhile, baseUpdatedAt: data.updated_at })
    setStatus({ status: 'saved' })
    return editedMeanwhile ? 'sync' : 'saved'
  } catch {
    if (isActive(userId)) setStatus({ status: 'off' })
    return 'failed'
  }
}

/** Withdraws consent: deletes the account copy, keeps the phone's. */
export async function stopSaving(): Promise<boolean> {
  const { userId } = useProfileSyncStore.getState()
  return userId ? exclusive(() => deleteRemote(userId)) : false
}

async function deleteRemote(userId: string): Promise<boolean> {
  if (!isActive(userId)) return false
  try {
    const { error } = await client()
      .from('dietary_profiles')
      .delete()
      .eq('user_id', userId)
      .abortSignal(AbortSignal.timeout(REQUEST_TIMEOUT_MS))
    if (error) return false
  } catch {
    return false
  }
  if (local().sync.ownerId === userId) {
    local().setSync({ ownerId: null, dirty: false, baseUpdatedAt: null })
  }
  if (isActive(userId)) setStatus({ status: 'off', notice: null })
  return true
}

/** Settles whose profile is on this phone after an account switch. */
export async function resolveOtherOwner(choice: 'keep' | 'fresh'): Promise<void> {
  if (useProfileSyncStore.getState().status !== 'other-owner') return
  if (choice === 'fresh') local().reset()
  else local().setSync({ ownerId: null, dirty: false, baseUpdatedAt: null })
  setStatus({ status: 'checking' })
  await syncProfile()
}

/* ---------------------------------------------------------------------------
 * "Can this verdict be trusted?"
 * ------------------------------------------------------------------------- */

export type ProfileWarning = 'unreadable' | 'checking' | 'unconfirmed' | 'other-owner' | null

/** Why the profile behind a verdict may be wrong, or null when it is fine. */
export function useProfileWarning(): ProfileWarning {
  const hydration = useDietaryProfileStore((s) => s.hydration)
  const ownerId = useDietaryProfileStore((s) => s.sync.ownerId)
  const { status, userId, confirmedFor } = useProfileSyncStore()

  if (status === 'other-owner') return 'other-owner'
  // This phone already holds the user's own profile, so offline is fine.
  const known = userId === null || confirmedFor === userId || ownerId === userId
  if (!known && status === 'checking') return 'checking'
  if (hydration === 'failed') return 'unreadable'
  if (!known) return 'unconfirmed'
  return null
}
