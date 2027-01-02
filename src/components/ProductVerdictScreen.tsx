import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from '@tanstack/react-router'
import {
  CircleCheck,
  CircleMinus,
  CloudOff,
  Info,
  TriangleAlert,
  Database,
  RefreshCw,
  ScanLine,
  PackageSearch,
  type LucideIcon,
} from 'lucide-react'
import { scoreProduct, type ScoreFlag } from '../lib/scoring'
import { NUTRIENT_FLAG_THRESHOLDS } from '../lib/scoring/bands'
import { isBeverage } from '../lib/scoring/categories'
import { normalizedToScoringInput } from '../lib/off'
import type { NutrimentsPer100 } from '../lib/scoring'
import { useProductLookup, ProductNotFoundError } from '../hooks/useProductLookup'
import { recordScan, useInvalidateScanHistory } from '../hooks/useScanHistory'
import { useAuth } from '../hooks/useAuth'
import {
  deriveVerdict,
  hasAnsweredAllergies,
  useVerdictProfile,
  verdictSentence,
  verdictWhenInDoubt,
  type Verdict,
} from '../stores/dietary-profile'
import { useAnnounce } from '../hooks/useAnnounce'
import { useScreen } from '../hooks/useScreen'
import { usePhoneScansStore } from '../stores/phone-scans'
import { AllergySetupActions } from './AllergySetup'
import { useProfileSyncStore, useProfileWarning } from '../lib/profile-sync'
import { ProfileWarningBanner } from './ProfileWarningBanner'
import { VerdictBanner } from './VerdictBanner'
import { ScoreRing } from './ScoreRing'
import { IngredientRow } from './IngredientRow'
import { BackButton } from './BackButton'

type TrafficLight = 'low' | 'medium' | 'high'

const LIGHT_META: Record<TrafficLight, { label: string; Icon: LucideIcon; text: string; bg: string }> = {
  low: { label: 'Low', Icon: CircleCheck, text: 'text-verdict-safe', bg: 'bg-verdict-safe/10' },
  medium: { label: 'Medium', Icon: CircleMinus, text: 'text-verdict-caution', bg: 'bg-verdict-caution/10' },
  high: { label: 'High', Icon: TriangleAlert, text: 'text-verdict-avoid', bg: 'bg-verdict-avoid/10' },
}

const NOVA_LABEL: Record<number, string> = {
  1: 'NOVA 1 — unprocessed or minimally processed',
  2: 'NOVA 2 — processed culinary ingredient',
  3: 'NOVA 3 — processed food',
  4: 'NOVA 4 — ultra-processed food',
}

const FLAG_META: Record<ScoreFlag['severity'], { text: string; bg: string; Icon: LucideIcon }> = {
  info: { text: 'text-ink-muted', bg: 'bg-ink/5', Icon: Info },
  warn: { text: 'text-verdict-caution', bg: 'bg-verdict-caution/10', Icon: CircleMinus },
  high: { text: 'text-verdict-avoid', bg: 'bg-verdict-avoid/10', Icon: TriangleAlert },
}

/* ---------------------------------------------------------------------------
 * Nutrition rows
 * ------------------------------------------------------------------------- */

/**
 * Low up to the first number, high above the second. UK front-of-pack limits,
 * per 100g of food or 100ml of drink. For drinks, "high" sugar starts where our
 * own score flags it (8g, stricter than the 11.25g on packs), so the two never
 * disagree on one screen.
 */
const LIGHT_LIMITS = {
  food: { fat: [3, 17.5], saturatedFat: [1.5, 5], sugars: [5, 22.5], salt: [0.3, 1.5] },
  drink: {
    fat: [1.5, 8.75],
    saturatedFat: [0.75, 2.5],
    sugars: [2.5, NUTRIENT_FLAG_THRESHOLDS.beverage.sugars],
    salt: [0.3, 0.75],
  },
} as const

interface NutrientDisplayRow {
  key: string
  label: string
  unit: string
  value: number | null
  light: TrafficLight | null
}

function nutrientDisplayRows(n: NutrimentsPer100, drink: boolean): NutrientDisplayRow[] {
  const limits = LIGHT_LIMITS[drink ? 'drink' : 'food']
  const light = (key: keyof typeof limits): TrafficLight | null => {
    const value = n[key]
    if (value === null) return null
    const [low, high] = limits[key]
    return value <= low ? 'low' : value > high ? 'high' : 'medium'
  }
  return [
    { key: 'energy', label: 'Energy', unit: 'kcal', value: n.energyKcal, light: null },
    { key: 'fat', label: 'Fat', unit: 'g', value: n.fat, light: light('fat') },
    { key: 'saturates', label: 'Saturates', unit: 'g', value: n.saturatedFat, light: light('saturatedFat') },
    { key: 'carbohydrates', label: 'Carbohydrates', unit: 'g', value: n.carbohydrates, light: null },
    { key: 'sugars', label: 'Sugars', unit: 'g', value: n.sugars, light: light('sugars') },
    { key: 'proteins', label: 'Protein', unit: 'g', value: n.proteins, light: null },
    { key: 'salt', label: 'Salt', unit: 'g', value: n.salt, light: light('salt') },
    { key: 'fiber', label: 'Fibre', unit: 'g', value: n.fiber, light: null },
  ]
}

function CategoryBar({ label, value }: { label: string; value: number }) {
  // Good/mediocre/poor was encoded in hue alone. The three verdict colours sit
  // at near-identical lightness, so a deuteranope cannot separate them — the
  // word carries the judgement, the colour only reinforces it.
  const tone = value >= 60 ? 'bg-verdict-safe' : value >= 40 ? 'bg-verdict-caution' : 'bg-verdict-avoid'
  const quality = value >= 60 ? 'Good' : value >= 40 ? 'Mixed' : 'Poor'
  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-x-2">
        <span className="text-sm font-medium text-ink">{label}</span>
        <span className="text-sm font-semibold tabular-nums text-ink-muted">
          <span className="font-bold text-ink">{quality}</span> · {value}/100
        </span>
      </div>
      <div
        role="progressbar"
        aria-label={`${label} score`}
        aria-valuenow={value}
        aria-valuemin={0}
        aria-valuemax={100}
        className="mt-1 h-2 w-full overflow-hidden rounded-full bg-ink/10"
      >
        <div className={`h-full rounded-full ${tone}`} style={{ width: `${value}%` }} />
      </div>
    </div>
  )
}

/* ---------------------------------------------------------------------------
 * Loading / not-found / error states
 * ------------------------------------------------------------------------- */

function ScreenShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-4 px-4 pb-[calc(96px+env(safe-area-inset-bottom))] pt-[calc(12px+env(safe-area-inset-top))]">
      {children}
    </div>
  )
}

function BackHeader({ title, subtitle }: { title: string; subtitle?: string }) {
  useScreen(title)
  return (
    <header className="flex items-start gap-2">
      <BackButton />
      <div className="min-w-0 py-1.5">
        <h1 className="text-xl font-bold break-words text-ink">{title}</h1>
        {subtitle && <p className="text-sm break-words text-ink-muted">{subtitle}</p>}
      </div>
    </header>
  )
}

/** Lets a screen announce after its early returns. */
function Announce({ message }: { message: string }) {
  useAnnounce(message)
  return null
}

/** When to admit that a lookup is taking a while. */
const SLOW_LOOKUP_MS = 4_000

/** Layout-reserving skeleton — same block order/heights as the loaded screen. */
function LoadingSkeleton() {
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), SLOW_LOOKUP_MS)
    return () => clearTimeout(timer)
  }, [])
  const message = slow
    ? 'Still looking. Your signal may be weak. If you can\u2019t wait, read the label.'
    : 'Looking up this product…'
  useAnnounce(message)
  return (
    <ScreenShell>
      <BackHeader title="Looking it up" />
      <p className="min-h-10 text-sm text-ink-muted">{message}</p>
      <div aria-hidden="true" className="h-[92px] animate-pulse rounded-2xl bg-ink/10" />
      <div aria-hidden="true" className="h-[164px] animate-pulse rounded-2xl bg-surface shadow-[0_8px_32px_rgba(23,29,20,0.08)]" />
      <div aria-hidden="true" className="h-[180px] animate-pulse rounded-2xl bg-surface shadow-[0_8px_32px_rgba(23,29,20,0.08)]" />
      <div aria-hidden="true" className="h-[240px] animate-pulse rounded-2xl bg-surface shadow-[0_8px_32px_rgba(23,29,20,0.08)]" />
      <div aria-hidden="true" className="h-[320px] animate-pulse rounded-2xl bg-surface shadow-[0_8px_32px_rgba(23,29,20,0.08)]" />
    </ScreenShell>
  )
}

function NotFoundState({ barcode }: { barcode: string }) {
  useScreen('Product not found')
  useAnnounce("We don't know this product yet, so we haven't checked it.")
  return (
    <div className="mx-auto flex w-full max-w-md flex-col items-center gap-4 px-4 pb-[calc(96px+env(safe-area-inset-bottom))] pt-[calc(24px+env(safe-area-inset-top))] text-center">
      <PackageSearch aria-hidden="true" size={48} strokeWidth={2} className="mt-12 text-ink-muted" />
      <h1 className="text-xl font-bold text-ink">We don't know this product yet</h1>
      <p className="text-sm text-ink-muted">
        Barcode <span className="font-semibold tabular-nums">{barcode}</span> isn't in Open Food
        Facts yet.
      </p>
      <p className="text-sm font-semibold text-ink">
        We haven't checked this product. Read the label before you eat it.
      </p>
      <Link
        to="/scan"
        className="flex min-h-11 items-center gap-2 rounded-xl bg-brand-700 px-5 font-semibold text-on-brand transition-colors active:scale-[0.98]"
      >
        <ScanLine aria-hidden="true" size={20} strokeWidth={2} />
        Try another barcode
      </Link>
    </div>
  )
}

function ErrorState({ barcode, onRetry }: { barcode: string; onRetry: () => void }) {
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false
  const title = offline ? "You're offline" : "Couldn't look up this product"
  useScreen(title)
  useAnnounce(`${title}. We haven't checked it. Read the label.`)
  return (
    <div className="mx-auto flex w-full max-w-md flex-col items-center gap-4 px-4 pb-[calc(96px+env(safe-area-inset-bottom))] pt-[calc(24px+env(safe-area-inset-top))] text-center">
      <CloudOff aria-hidden="true" size={48} strokeWidth={2} className="mt-12 text-ink-muted" />
      <h1 className="text-xl font-bold text-ink">{title}</h1>
      <p className="text-sm text-ink-muted">
        {offline ? (
          <>
            We need a connection to look up barcode{' '}
            <span className="font-semibold tabular-nums">{barcode}</span>.
          </>
        ) : (
          <>
            We couldn't reach Open Food Facts for barcode{' '}
            <span className="font-semibold tabular-nums">{barcode}</span>. Check your connection and
            try again.
          </>
        )}
      </p>
      <p className="text-sm font-semibold text-ink">
        We haven't checked this product. Read the label before you eat it.
      </p>
      <button
        type="button"
        onClick={onRetry}
        className="flex min-h-11 items-center gap-2 rounded-xl bg-brand-700 px-5 font-semibold text-on-brand transition-colors active:scale-[0.98]"
      >
        <RefreshCw aria-hidden="true" size={20} strokeWidth={2} />
        Retry
      </button>
      <Link
        to="/scan"
        className="flex min-h-11 items-center gap-2 rounded-xl bg-surface px-5 font-semibold text-ink shadow-[0_8px_32px_rgba(23,29,20,0.08)] transition-colors active:scale-[0.98]"
      >
        <ScanLine aria-hidden="true" size={20} strokeWidth={2} />
        Try another barcode
      </Link>
    </div>
  )
}

/* ---------------------------------------------------------------------------
 * Main screen
 * ------------------------------------------------------------------------- */

function formatFetchedAt(iso: string): string {
  const date = new Date(iso)
  return Number.isNaN(date.getTime())
    ? iso
    : date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
}

const YEAR_MS = 365 * 24 * 60 * 60 * 1000

/** True when Open Food Facts last changed the record over a year ago. */
function isOldRecord(iso: string | null): boolean {
  return iso !== null && Date.now() - Date.parse(iso) > YEAR_MS
}

/** The label reminder that sits inside the banner, where it will be read. */
function labelCaveat(verdict: Verdict, recordUpdatedAt: string | null): string | undefined {
  if (verdict === 'avoid') return undefined
  return recordUpdatedAt && isOldRecord(recordUpdatedAt)
    ? `This record was last updated on ${formatFetchedAt(recordUpdatedAt)}, so the recipe may have changed. Always check the label.`
    : 'Recipes change. Always check the label.'
}

/**
 * Product verdict screen — the hero screen of the app. Rendered by
 * /product/$barcode; kept as a plain component so it can be render-tested
 * without the generated route tree. Data comes from the Supabase products
 * cache or live Open Food Facts via useProductLookup.
 */
export function ProductVerdictScreen({ barcode }: { barcode: string }) {
  const { data: product, error, isPending, refetch } = useProductLookup(barcode)
  const { session, loading: checkingSession } = useAuth()
  const profile = useVerdictProfile()
  const warning = useProfileWarning()
  const syncUserId = useProfileSyncStore((s) => s.userId)
  const addPhoneScan = usePhoneScansStore((s) => s.addScan)
  const invalidateScanHistory = useInvalidateScanHistory()

  const score = useMemo(
    () => (product ? scoreProduct(normalizedToScoringInput(product)) : null),
    [product],
  )
  const verdict = useMemo(() => (product ? deriveVerdict(product, profile) : null), [product, profile])

  // One history entry per product view: on the phone when signed out, in the
  // account when signed in. If the account can't take it, the phone keeps it.
  const recordedKeyRef = useRef<string | null>(null)
  useEffect(() => {
    if (checkingSession || !product || !score || !verdict) return
    if (!session) {
      const key = `phone:${product.barcode}`
      if (recordedKeyRef.current === key) return
      recordedKeyRef.current = key
      addPhoneScan(product, score.score)
      return
    }
    // Wait until this user's saved profile has been looked up.
    if (syncUserId !== session.user.id || warning === 'checking') return
    const key = `${session.user.id}:${product.barcode}`
    if (recordedKeyRef.current === key) return
    recordedKeyRef.current = key
    void recordScan({
      userId: session.user.id,
      barcode: product.barcode,
      productId: product.supabaseProductId,
      // History is a safety record: never store a verdict we do not stand by.
      verdict: warning || verdict.verdict === 'unchecked' ? null : verdict.verdict,
      score: score.score,
      ruleVersion: score.ruleVersion,
    }).then((ok) => {
      if (ok) invalidateScanHistory()
      else addPhoneScan(product, score.score)
    })
  }, [checkingSession, session, syncUserId, warning, product, score, verdict, invalidateScanHistory, addPhoneScan])

  if (isPending) return <LoadingSkeleton />

  if (!product) {
    if (error instanceof ProductNotFoundError) return <NotFoundState barcode={barcode} />
    return <ErrorState barcode={barcode} onRetry={() => void refetch()} />
  }

  const drink = isBeverage(product.categories)
  const rows = nutrientDisplayRows(product.nutriments, drink)
  const scoreResult = score as NonNullable<typeof score>
  const verdictResult = verdict as NonNullable<typeof verdict>
  const shownVerdict = warning ? verdictWhenInDoubt(verdictResult) : verdictResult
  const askForAllergies = shownVerdict.verdict === 'unchecked' && !hasAnsweredAllergies(profile)

  return (
    <ScreenShell>
      <Announce message={`${product.name}. ${verdictSentence(shownVerdict)}`} />
      <BackHeader title={product.name} subtitle={product.brand} />

      {product.stale && (
        <p
          role="status"
          className="flex items-start gap-2 rounded-xl border border-verdict-caution bg-verdict-caution/10 p-3 text-sm text-ink"
        >
          <CloudOff aria-hidden="true" size={16} strokeWidth={2} className="mt-0.5 shrink-0 text-verdict-caution" />
          <span>
            <span className="font-semibold">Showing a saved copy.</span> We couldn't reach Open Food
            Facts. This is from {formatFetchedAt(product.fetchedAt)} and may be out of date.
          </span>
        </p>
      )}

      {warning && <ProfileWarningBanner warning={warning} />}

      <VerdictBanner
        result={shownVerdict}
        caveat={labelCaveat(shownVerdict.verdict, product.recordUpdatedAt)}
      >
        {askForAllergies && <AllergySetupActions />}
      </VerdictBanner>

      <section className="flex flex-wrap items-center gap-4 rounded-2xl bg-surface p-4 shadow-[0_8px_32px_rgba(23,29,20,0.08)]">
        <ScoreRing score={scoreResult.score} />
        {/* Drops below the ring when the text is too big to sit beside it. */}
        <div className="min-w-min max-w-full flex-[1_1_0%]">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-heading text-base font-bold whitespace-nowrap text-ink">
              Health score
            </h2>
            {scoreResult.lowConfidence && (
              <span className="inline-flex items-center gap-1 rounded-full bg-ink/5 px-2 py-0.5 text-xs font-semibold text-ink-muted">
                <Info aria-hidden="true" size={12} strokeWidth={2} />
                Limited data
              </span>
            )}
          </div>
          <p className="mt-1 text-sm text-ink-muted">
            {product.novaGroup ? NOVA_LABEL[product.novaGroup] : 'Processing level unknown'}
          </p>
          <p className="mt-2 text-xs text-ink-muted">
            Worked out on your phone from fixed rules, never by AI. Rules {scoreResult.ruleVersion}.
          </p>
        </div>
      </section>

      <section className="rounded-2xl bg-surface p-4 shadow-[0_8px_32px_rgba(23,29,20,0.08)]">
        <h2 className="font-heading text-base font-bold text-ink">Score breakdown</h2>
        <div className="mt-3 flex flex-col gap-3">
          <CategoryBar label="Nutrition" value={scoreResult.breakdown.nutrition} />
          <CategoryBar label="Additives" value={scoreResult.breakdown.additives} />
          <CategoryBar label="Processing" value={scoreResult.breakdown.processing} />
        </div>
        {scoreResult.flags.length > 0 && (
          <ul aria-label="Score flags" className="mt-3 flex flex-wrap gap-2">
            {scoreResult.flags.map((flag) => {
              const meta = FLAG_META[flag.severity]
              return (
                <li
                  key={flag.tag}
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ${meta.bg} ${meta.text}`}
                >
                  <meta.Icon aria-hidden="true" size={14} strokeWidth={2} />
                  {flag.label}
                </li>
              )
            })}
          </ul>
        )}
      </section>

      <section className="rounded-2xl bg-surface p-4 shadow-[0_8px_32px_rgba(23,29,20,0.08)]">
        <h2 className="font-heading text-base font-bold text-ink">Ingredients</h2>
        {product.ingredients.length > 0 ? (
          <>
            <ul className="mt-1 flex flex-col divide-y divide-ink/10">
              {product.ingredients.map((ingredient, index) => (
                <li key={`${ingredient.name}-${index}`}>
                  <IngredientRow ingredient={ingredient} />
                </li>
              ))}
            </ul>
            {product.ingredients.some((i) => i.riskClass === 'unknown') && (
              <p className="mt-2 text-sm text-ink-muted">
                Unverified means we couldn&apos;t match that ingredient. If you have allergies, we
                treat it with caution.
              </p>
            )}
          </>
        ) : (
          <p className="mt-2 text-sm text-ink-muted">
            No ingredient list available for this product yet. If you have allergies, always check
            the physical label.
          </p>
        )}
      </section>

      <section className="rounded-2xl bg-surface p-4 shadow-[0_8px_32px_rgba(23,29,20,0.08)]">
        <h2 className="font-heading text-base font-bold text-ink">
          Nutrition per {drink ? '100ml' : '100g'}
        </h2>
        <ul className="mt-1 divide-y divide-ink/10 text-sm">
          {rows.map((row) => {
            const level = row.light && LIGHT_META[row.light]
            return (
              <li key={row.key} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5">
                <span className="flex-1 text-ink">{row.label}</span>
                <span className="font-medium tabular-nums text-ink">
                  {row.value === null ? (
                    <>
                      <span aria-hidden="true">—</span>
                      <span className="sr-only">not known</span>
                    </>
                  ) : (
                    `${row.value}${row.unit}`
                  )}
                </span>
                <span className="min-w-[5.5rem] text-right">
                  {level && (
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ${level.bg} ${level.text}`}
                    >
                      <level.Icon aria-hidden="true" size={14} strokeWidth={2} />
                      {level.label}
                    </span>
                  )}
                </span>
              </li>
            )
          })}
        </ul>
      </section>

      <p className="flex items-start gap-2 px-1 text-xs text-ink-muted">
        <Database aria-hidden="true" size={14} strokeWidth={2} className="mt-0.5 shrink-0" />
        <span>
          Product data from Open Food Facts (ODbL).{' '}
          {product.recordUpdatedAt
            ? `They last changed this record on ${formatFetchedAt(product.recordUpdatedAt)}.`
            : `We don't know when they last changed this record. We copied it on ${formatFetchedAt(product.fetchedAt)}.`}{' '}
          The recipe on the shelf may be newer.
        </span>
      </p>

      <footer className="rounded-2xl border border-ink/10 bg-surface p-3 text-center text-xs text-ink-muted">
        Informational only, not medical advice. Always check the physical label.
      </footer>
    </ScreenShell>
  )
}
