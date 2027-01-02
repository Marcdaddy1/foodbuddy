/**
 * Scans kept on this phone: everything scanned while signed out, and any scan
 * that could not reach the account.
 *
 * PRIVACY (CLAUDE.md hard rule #3): never log these or send them anywhere. No
 * verdict is stored, because it would reveal the user's allergies.
 */
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { NormalizedIngredient, NormalizedProduct } from '../lib/off'
import { phoneStorage } from './phone-storage'

export const PHONE_SCANS_STORAGE_KEY = 'foodbuddy-scans'
export const MAX_PHONE_SCANS = 50

export interface PhoneScan {
  id: string
  barcode: string
  /** ISO time. */
  scannedAt: string
  score: number
  /** What we knew at the time. null when it cannot be trusted any more. */
  product: NormalizedProduct | null
}

interface PhoneScansState {
  scans: PhoneScan[]
  addScan: (product: NormalizedProduct, score: number) => void
  clearScans: () => void
}

function isStringList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((v) => typeof v === 'string')
}

function isIngredientList(value: unknown): value is NormalizedIngredient[] {
  return (
    Array.isArray(value) &&
    value.every((v) => typeof v?.name === 'string' && isStringList(v.allergenTags))
  )
}

/**
 * A saved product still decides a verdict, so every field the verdict reads
 * has to be there. Anything less comes back as "Not checked".
 */
function asProduct(value: unknown, barcode: string): NormalizedProduct | null {
  const p = value as NormalizedProduct | null
  const whole =
    typeof p === 'object' &&
    p !== null &&
    p.barcode === barcode &&
    typeof p.name === 'string' &&
    typeof p.brand === 'string' &&
    (p.ingredientsRaw === null || typeof p.ingredientsRaw === 'string') &&
    typeof p.nutriments === 'object' &&
    p.nutriments !== null &&
    isIngredientList(p.ingredients) &&
    isIngredientList(p.flatIngredients) &&
    [p.categories, p.additiveTags, p.allergenTags, p.tracesTags].every(isStringList)
  return whole ? p : null
}

/** Reads saved scans back, dropping anything damaged. */
export function cleanScans(saved: unknown): PhoneScan[] {
  if (!Array.isArray(saved)) return []
  return saved.flatMap((s) =>
    typeof s?.id === 'string' &&
    typeof s.barcode === 'string' &&
    typeof s.scannedAt === 'string' &&
    !Number.isNaN(Date.parse(s.scannedAt)) &&
    Number.isFinite(s.score)
      ? [{ ...s, product: asProduct(s.product, s.barcode) }]
      : [],
  )
}

const sameDay = (a: string, b: string) => new Date(a).toDateString() === new Date(b).toDateString()

export const usePhoneScansStore = create<PhoneScansState>()(
  persist(
    (set) => ({
      scans: [],
      addScan: (product, score) =>
        set(({ scans }) => {
          const scannedAt = new Date().toISOString()
          const scan = { id: `phone-${crypto.randomUUID()}`, barcode: product.barcode, scannedAt, score, product }
          // Opening the same product again today moves it up, not in twice.
          const others = scans.filter(
            (s) => s.barcode !== product.barcode || !sameDay(s.scannedAt, scannedAt),
          )
          return { scans: [scan, ...others].slice(0, MAX_PHONE_SCANS) }
        }),
      clearScans: () => set({ scans: [] }),
    }),
    {
      name: PHONE_SCANS_STORAGE_KEY,
      version: 1,
      storage: phoneStorage<Pick<PhoneScansState, 'scans'>>(),
      partialize: ({ scans }) => ({ scans }),
      merge: (saved, current) => ({
        ...current,
        scans: cleanScans((saved as Partial<PhoneScansState> | undefined)?.scans),
      }),
    },
  ),
)
