/**
 * Account lifecycle: export my data (GDPR Art. 20) and delete my account
 * (GDPR Art. 17 + Google Play User Data policy).
 *
 * PRIVACY: an export contains the user's sensitive dietary data by definition.
 * It is assembled in memory and handed straight to the user — never logged,
 * never sent anywhere, never attached to a telemetry event.
 */
import { supabase } from './supabase'
import {
  DIETARY_PROFILE_STORAGE_KEY,
  pickProfile,
  useDietaryProfileStore,
} from '../stores/dietary-profile'
import { LISTS_STORAGE_KEY, useListsStore } from '../stores/lists'
import { PHONE_SCANS_STORAGE_KEY, usePhoneScansStore } from '../stores/phone-scans'

export const SUPPORT_EMAIL = 'contact@aegeanpulse.com'

export type AccountActionResult =
  | { ok: true }
  | { ok: false; message: string }

/**
 * Wipes locally persisted personal data. Called after deletion so nothing
 * sensitive survives on the device — a deleted account must not leave an
 * allergy profile sitting in localStorage for the next person to use the phone.
 */
export function clearLocalPersonalData(): void {
  // Memory first: the store writes itself back to storage on its next change.
  useDietaryProfileStore.getState().reset()
  usePhoneScansStore.getState().clearScans()
  useListsStore.getState().clearLists()
  try {
    localStorage.removeItem(DIETARY_PROFILE_STORAGE_KEY)
    localStorage.removeItem(PHONE_SCANS_STORAGE_KEY)
    localStorage.removeItem(LISTS_STORAGE_KEY)
  } catch {
    // Private-mode / storage-disabled browsers: nothing persisted, nothing to clear.
  }
}

/**
 * Permanently deletes the signed-in user's account and all associated data,
 * then ends the local session.
 *
 * The server derives the account to delete from the caller's access token, so
 * there is no user id to pass and no way for this call to target anyone else.
 */
export async function deleteAccount(): Promise<AccountActionResult> {
  if (!supabase) {
    return { ok: false, message: 'Not connected to the server. Try again later.' }
  }

  let userId: string
  try {
    const {
      data: { session },
    } = await supabase.auth.getSession()
    if (!session) {
      return { ok: false, message: 'You are not signed in.' }
    }
    userId = session.user.id

    const { error } = await supabase.functions.invoke('delete-account', {
      method: 'POST',
    })

    if (error) {
      return {
        ok: false,
        message: `We could not delete your account just now. Check your connection and try again, or email ${SUPPORT_EMAIL}.`,
      }
    }
  } catch {
    return {
      ok: false,
      message:
        'We could not reach the server. Check your connection and try again.',
    }
  }

  // The account is gone; the local session is now invalid regardless of whether
  // signOut() can reach the server, so failures here are not worth surfacing.
  if (!deviceProfileBelongsToAnother(userId)) clearLocalPersonalData()
  await supabase.auth.signOut().catch(() => undefined)

  return { ok: true }
}

/** On a shared phone the stored profile can be someone else's. */
function deviceProfileBelongsToAnother(userId: string): boolean {
  const { ownerId } = useDietaryProfileStore.getState().sync
  return ownerId !== null && ownerId !== userId
}

export interface ExportedData {
  exportedAt: string
  account: { id: string; email: string | null }
  profile: unknown
  /** The copy saved to the account. null when the user has not agreed to save. */
  dietaryProfile: unknown
  /** The copy on this phone, which may hold edits not saved yet. */
  dietaryProfileOnThisDevice: unknown
  scanHistory: unknown[]
  /** Scans and lists that only exist on this phone. */
  scansOnThisDevice: unknown[]
  listsOnThisDevice: unknown[]
  favorites: unknown[]
  lists: unknown[]
  listItems: unknown[]
}

/**
 * Assembles everything the account owns into a single JSON object. Every query
 * runs as the user under RLS, so this can only ever return their own rows.
 */
export async function exportMyData(): Promise<
  { ok: true; data: ExportedData } | { ok: false; message: string }
> {
  if (!supabase) {
    return { ok: false, message: 'Not connected to the server. Try again later.' }
  }

  try {
    const {
      data: { session },
    } = await supabase.auth.getSession()
    if (!session) {
      return { ok: false, message: 'You are not signed in.' }
    }

    const userId = session.user.id

    const [profile, dietary, history, favorites, lists] = await Promise.all([
      supabase.from('profiles').select('*').eq('id', userId).maybeSingle(),
      supabase.from('dietary_profiles').select('*').eq('user_id', userId).maybeSingle(),
      supabase.from('scan_history').select('*').order('scanned_at', { ascending: false }),
      supabase.from('favorites').select('*'),
      supabase.from('lists').select('*'),
    ])

    // A failed query must not turn into "you have none of this" in a legal export.
    if ([profile, dietary, history, favorites, lists].some((r) => r.error)) {
      return { ok: false, message: 'Could not build your export. Try again.' }
    }

    const listIds = (lists.data ?? []).map((l) => l.id)
    const listItems = listIds.length
      ? await supabase.from('list_items').select('*').in('list_id', listIds)
      : { data: [] as unknown[], error: null }
    if (listItems.error) {
      return { ok: false, message: 'Could not build your export. Try again.' }
    }

    return {
      ok: true,
      data: {
        exportedAt: new Date().toISOString(),
        account: { id: userId, email: session.user.email ?? null },
        profile: profile.data ?? null,
        // Both copies: saving to the account is optional, so the table alone
        // could silently omit the most sensitive category this export covers.
        dietaryProfile: dietary.data ?? null,
        dietaryProfileOnThisDevice: deviceProfileBelongsToAnother(userId)
          ? null
          : pickProfile(useDietaryProfileStore.getState()),
        scanHistory: history.data ?? [],
        scansOnThisDevice: usePhoneScansStore
          .getState()
          .scans.map(({ barcode, scannedAt, score, product }) => ({
            barcode,
            scannedAt,
            score,
            name: product?.name ?? null,
          })),
        listsOnThisDevice: useListsStore.getState().lists,
        favorites: favorites.data ?? [],
        lists: lists.data ?? [],
        listItems: listItems.data ?? [],
      },
    }
  } catch {
    return { ok: false, message: 'Could not build your export. Try again.' }
  }
}
