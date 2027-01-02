/**
 * Scan history: scans kept on this phone, plus the account's when signed in.
 *
 * PRIVACY (CLAUDE.md hard rule #3): verdicts derive from the user's sensitive
 * dietary profile. Never log rows or send them to analytics; failures are
 * ignored silently by design.
 */
import { useCallback, useMemo } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { normalizedFromProductRow, type NormalizedProduct } from '../lib/off'
import { useProfileWarning } from '../lib/profile-sync'
import { supabase } from '../lib/supabase'
import {
  deriveVerdict,
  useVerdictProfile,
  verdictWhenInDoubt,
  type CheckedVerdict,
  type Verdict,
  type VerdictProduct,
} from '../stores/dietary-profile'
import { usePhoneScansStore } from '../stores/phone-scans'

export interface ScanHistoryEntry {
  id: string
  barcode: string
  scannedAt: Date
  score: number | null
  /** Our copy of the product, null when we never saved one. */
  product: NormalizedProduct | null
}

export const SCAN_HISTORY_QUERY_KEY = ['scan-history'] as const

async function fetchScanHistory(userId: string, limit: number): Promise<ScanHistoryEntry[]> {
  if (!supabase) return []
  const { data, error } = await supabase
    .from('scan_history')
    .select('id, barcode, scanned_at, score')
    .eq('user_id', userId)
    .order('scanned_at', { ascending: false })
    .limit(limit)
  if (error) throw new Error(error.message)
  const scans = data ?? []
  if (scans.length === 0) return []

  // Looked up by barcode: a first scan is recorded before our copy exists, so
  // its product_id is empty.
  const { data: rows, error: productsError } = await supabase
    .from('products')
    .select('*')
    .in('barcode', [...new Set(scans.map((scan) => scan.barcode))])
  if (productsError) throw new Error(productsError.message)
  const products = new Map((rows ?? []).map((row) => [row.barcode, normalizedFromProductRow(row, false)]))

  return scans.map((scan) => ({
    id: scan.id,
    barcode: scan.barcode,
    scannedAt: new Date(scan.scanned_at),
    score: scan.score,
    product: products.get(scan.barcode) ?? null,
  }))
}

/**
 * The verdict a past scan gets TODAY. The one saved at scan time is never shown:
 * add an allergy and last week's "Safe" would still say Safe.
 */
export function useCurrentVerdict(): (product: VerdictProduct | null) => Verdict {
  const profile = useVerdictProfile()
  const inDoubt = useProfileWarning() !== null
  return useCallback(
    (product) => {
      if (!product) return 'unchecked'
      const result = deriveVerdict(product, profile)
      return (inDoubt ? verdictWhenInDoubt(result) : result).verdict
    },
    [profile, inDoubt],
  )
}

/** How many scans History goes back. */
export const HISTORY_LIMIT = 50

/** The account's scans. Disabled while signed out. */
function useAccountScans(userId: string | undefined, limit: number) {
  return useQuery<ScanHistoryEntry[]>({
    queryKey: [...SCAN_HISTORY_QUERY_KEY, userId, limit],
    queryFn: () => fetchScanHistory(userId as string, limit),
    enabled: Boolean(userId) && supabase !== null,
    staleTime: 30_000,
  })
}

export interface ScanHistory {
  /** Newest first. */
  scans: ScanHistoryEntry[]
  loading: boolean
  /** The account's scans could not be loaded. Scans on the phone still show. */
  failed: boolean
  retry: () => void
}

/** Every scan we can show: the ones on this phone, and the account's. */
export function useScanHistory(userId: string | undefined, limit = HISTORY_LIMIT): ScanHistory {
  const account = useAccountScans(userId, limit)
  const onPhone = usePhoneScansStore((s) => s.scans)
  const scans = useMemo(
    () =>
      [
        ...onPhone.map((scan) => ({ ...scan, scannedAt: new Date(scan.scannedAt) })),
        ...(account.data ?? []),
      ]
        .sort((a, b) => b.scannedAt.getTime() - a.scannedAt.getTime())
        .slice(0, limit),
    [onPhone, account.data, limit],
  )
  return {
    scans,
    loading: account.isLoading,
    failed: account.isError,
    retry: () => void account.refetch(),
  }
}

export interface RecordScanInput {
  userId: string
  barcode: string
  productId: string | null
  /** null when no allergies are set, or the profile could not be confirmed. */
  verdict: CheckedVerdict | null
  score: number
  ruleVersion: string
}

/**
 * Persist one scan_history row. Failures are swallowed silently — recording
 * history must never break the verdict screen.
 */
export async function recordScan(input: RecordScanInput): Promise<boolean> {
  if (!supabase) return false
  try {
    const { error } = await supabase.from('scan_history').insert({
      user_id: input.userId,
      barcode: input.barcode,
      product_id: input.productId,
      verdict: input.verdict,
      score: input.score,
      rule_version: input.ruleVersion,
    })
    return !error
  } catch {
    return false
  }
}

/** Invalidate cached history lists after a new scan lands. */
export function useInvalidateScanHistory() {
  const queryClient = useQueryClient()
  return () => {
    void queryClient.invalidateQueries({ queryKey: SCAN_HISTORY_QUERY_KEY })
  }
}
