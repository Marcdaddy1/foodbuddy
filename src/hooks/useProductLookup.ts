/**
 * Product lookup hook — resolves a barcode to a NormalizedProduct.
 *
 * Resolution order:
 *   (a) Supabase `products` cache, when off_last_fetched_at is within 30 days
 *   (b) Open Food Facts direct; on success, fire-and-forget POST to the
 *       cache-product edge function (non-blocking, errors only console.warn)
 *   (c) stale Supabase row as offline / OFF-down fallback (marked stale)
 *
 * Not-found and parse/network errors are distinct: components check
 * `error instanceof ProductNotFoundError` for the friendly not-found state.
 */
import { useQuery, type UseQueryResult } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import {
  fetchOffProduct,
  normalizedFromProductRow,
  OffNotFoundError,
  type NormalizedProduct,
  type ProductRow,
} from '../lib/off'

/** Barcode has no product — neither in OFF nor in our cache. */
export class ProductNotFoundError extends Error {
  constructor(barcode: string) {
    super(`No product found for barcode ${barcode}`)
    this.name = 'ProductNotFoundError'
  }
}

export const CACHE_FRESH_MS = 30 * 24 * 60 * 60 * 1000 // 30 days

/** EAN-8 … EAN-14 (incl. UPC-A/EAN-13). */
export function isValidBarcode(barcode: string): boolean {
  return /^\d{8,14}$/.test(barcode)
}

function isCacheFresh(row: ProductRow, now: number): boolean {
  if (!row.off_last_fetched_at) return false
  const fetched = Date.parse(row.off_last_fetched_at)
  return Number.isFinite(fetched) && now - fetched < CACHE_FRESH_MS
}

async function readCachedRow(barcode: string): Promise<ProductRow | null> {
  if (!supabase) return null
  try {
    const { data, error } = await supabase
      .from('products')
      .select('*')
      .eq('barcode', barcode)
      .maybeSingle()
    if (error) {
      console.warn('[foodbuddy] products cache read failed:', error.message)
      return null
    }
    return data
  } catch {
    return null // cache unreachable — fall through to OFF
  }
}

/**
 * Fire-and-forget write-through to the cache-product edge function.
 * MUST never block or fail the lookup — errors are swallowed with a warn
 * (the function may simply not be deployed yet).
 */
function cacheProductNonBlocking(barcode: string, raw: unknown): void {
  if (!supabase || raw === undefined) return
  supabase.functions
    .invoke('cache-product', { body: { barcode, product: raw } })
    .then(({ error }) => {
      if (error) console.warn('[foodbuddy] cache-product failed (non-blocking):', error.message)
    })
    .catch((err: unknown) => {
      console.warn('[foodbuddy] cache-product failed (non-blocking):', err)
    })
}

/**
 * Open Food Facts occasionally accepts a connection and then never responds
 * (captive portals, tunnel handoff). Without a deadline `fetch` never settles,
 * so the verdict screen sits on its skeleton forever with no retry affordance.
 */
const LOOKUP_TIMEOUT_MS = 8_000

/** Our own copy is a shortcut. On a weak signal, stop waiting and ask OFF. */
const CACHE_TIMEOUT_MS = 2_500

/** The result, or null if it is not there within `ms`. `promise` never rejects. */
async function within<T>(ms: number, promise: Promise<T | null>): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const deadline = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), ms)
  })
  try {
    return await Promise.race([promise, deadline])
  } finally {
    clearTimeout(timer)
  }
}

export async function lookupProduct(
  barcode: string,
  signal?: AbortSignal,
): Promise<NormalizedProduct> {
  if (!isValidBarcode(barcode)) throw new ProductNotFoundError(barcode)

  // (a) fresh Supabase cache, if it answers in time
  const cacheRead = readCachedRow(barcode)
  const cached = await within(CACHE_TIMEOUT_MS, cacheRead)
  if (cached && isCacheFresh(cached, Date.now())) {
    return normalizedFromProductRow(cached, false)
  }

  // (b) Open Food Facts direct
  try {
    const timeout = AbortSignal.timeout(LOOKUP_TIMEOUT_MS)
    const combined =
      signal && 'any' in AbortSignal
        ? AbortSignal.any([signal, timeout])
        : timeout
    const { product, raw } = await fetchOffProduct(barcode, { signal: combined })
    cacheProductNonBlocking(barcode, raw)
    return product
  } catch (err) {
    // (c) any cached row when OFF is down/unreachable, even one that came late
    const fallback = cached ?? (await within(0, cacheRead))
    if (fallback) return normalizedFromProductRow(fallback, true)
    if (err instanceof OffNotFoundError) throw new ProductNotFoundError(barcode)
    throw err
  }
}

export function useProductLookup(barcode: string): UseQueryResult<NormalizedProduct> {
  return useQuery<NormalizedProduct>({
    queryKey: ['product', barcode],
    queryFn: ({ signal }) => lookupProduct(barcode, signal),
    // The OFF client already does its own single backoff retry — never
    // retry-storm OFF from the query layer, and never retry a not-found.
    retry: false,
    // Without this the query pauses while offline and never reports an error.
    networkMode: 'always',
    refetchOnReconnect: true,
    staleTime: 5 * 60 * 1000,
    gcTime: 24 * 60 * 60 * 1000,
  })
}
