/**
 * Dietary profile store + verdict derivation.
 *
 * PRIVACY (CLAUDE.md hard rule #3): everything in this store is sensitive
 * health data. It must NEVER be sent to Sentry, PostHog, logs, or any
 * telemetry payload.
 *
 * VERDICT LOGIC IS PLACEHOLDER UI LOGIC. The real verdict engine (full OFF
 * taxonomy resolution, cross-contamination rules, severity weighting) lands
 * in Phase 2. What must already hold — and is unit-tested — is the
 * conservative-failure rule from CLAUDE.md hard rule #2:
 * unknown/unparseable ingredient + a declared allergy => Caution, never Safe.
 */
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { canonicalAllergen, canonicalAllergenSet } from '../lib/allergens'
import { allergensNamedIn, allergensOftenIn, tracesNamedIn } from '../lib/allergen-scan'
import { checkDiet, type DietProduct } from '../lib/diet'
import { toWords, withoutTraces } from '../lib/label-text'

/* ---------------------------------------------------------------------------
 * Option catalogs (EU "14 major allergens" + common patterns)
 * ------------------------------------------------------------------------- */

export interface AllergenOption {
  tag: string
  label: string
}

export const ALLERGEN_OPTIONS: AllergenOption[] = [
  { tag: 'en:milk', label: 'Milk' },
  { tag: 'en:eggs', label: 'Eggs' },
  { tag: 'en:peanuts', label: 'Peanuts' },
  { tag: 'en:nuts', label: 'Tree nuts' },
  { tag: 'en:soybeans', label: 'Soy' },
  { tag: 'en:gluten', label: 'Gluten (wheat)' },
  { tag: 'en:fish', label: 'Fish' },
  { tag: 'en:crustaceans', label: 'Crustaceans' },
  { tag: 'en:molluscs', label: 'Molluscs' },
  { tag: 'en:celery', label: 'Celery' },
  { tag: 'en:mustard', label: 'Mustard' },
  { tag: 'en:sesame-seeds', label: 'Sesame' },
  { tag: 'en:sulphur-dioxide-and-sulphites', label: 'Sulphites' },
  { tag: 'en:lupin', label: 'Lupin' },
]

export function allergenLabel(tag: string): string {
  return ALLERGEN_OPTIONS.find((a) => a.tag === tag)?.label ?? tag.replace(/^en:/, '')
}

export interface IntoleranceOption {
  id: string
  label: string
  /** Allergen tags whose presence triggers a Caution for this intolerance. */
  tags: string[]
}

export const INTOLERANCE_OPTIONS: IntoleranceOption[] = [
  { id: 'lactose', label: 'Lactose', tags: ['en:milk'] },
  { id: 'gluten-sensitivity', label: 'Gluten sensitivity', tags: ['en:gluten'] },
  { id: 'soy', label: 'Soy', tags: ['en:soybeans'] },
  { id: 'sulphites', label: 'Sulphites', tags: ['en:sulphur-dioxide-and-sulphites'] },
]

export interface DietPatternOption {
  /** What each diet rules out lives in src/lib/diet.ts, keyed by this id. */
  id: string
  label: string
}

export const DIET_PATTERN_OPTIONS: DietPatternOption[] = [
  { id: 'vegan', label: 'Vegan' },
  { id: 'vegetarian', label: 'Vegetarian' },
  { id: 'pescatarian', label: 'Pescatarian' },
  { id: 'low-sugar', label: 'Low sugar' },
]

export type AllergySeverity = 'mild' | 'moderate' | 'severe'

export const SEVERITIES: AllergySeverity[] = ['mild', 'moderate', 'severe']

export interface AllergyEntry {
  tag: string
  severity: AllergySeverity
}

/* ---------------------------------------------------------------------------
 * Verdict derivation — pure function, unit-tested
 * ------------------------------------------------------------------------- */

export type Verdict = 'safe' | 'caution' | 'avoid'

export interface VerdictInput {
  allergies: AllergyEntry[]
  intolerances: string[]
  dietPatterns: string[]
  customAvoid: string[]
}

export interface VerdictResult {
  verdict: Verdict
  /** Human-readable triggering rule, e.g. "Contains Milk — your allergy". */
  rule: string
}

/**
 * Canonical groups for a list of tags. A tag the group list does not know
 * ("en:haddock") is read as text before we give up on it.
 */
function resolveAllergens(tags: readonly string[]) {
  const { resolved, unresolved } = canonicalAllergenSet(tags)
  const stillUnknown = unresolved.filter((tag) => {
    // "de:Milchprodukte" is settled. "Milch, Xyz" is only half settled.
    const parts = toWords(tag).split('|').filter(Boolean).map(allergensNamedIn)
    for (const group of parts.flat()) resolved.add(group)
    return parts.length === 0 || parts.some((groups) => groups.length === 0)
  })
  return { resolved, unresolved: stillUnknown }
}

const WORSE: Record<Verdict, number> = { safe: 0, caution: 1, avoid: 2 }

/**
 * Structural product input for verdict derivation. Both MockProduct
 * (mock-catalog) and NormalizedProduct (src/lib/off) satisfy this shape —
 * NormalizedProduct declares traces as `tracesTags`, mocks as `mayContainTags`;
 * both are honored (union) so traces are never dropped.
 */
export interface VerdictProduct extends DietProduct {
  name: string
  /** "May contain traces of…" tags (mock-catalog naming). */
  mayContainTags?: ReadonlyArray<string>
  /** "May contain traces of…" tags (OFF naming). */
  tracesTags?: ReadonlyArray<string>
}

/**
 * Derive a Safe / Caution / Avoid verdict for a product against a profile.
 *
 * Pure and deterministic — no AI, no I/O (CLAUDE.md hard rule #1).
 * PLACEHOLDER: the real Phase-2 engine adds taxonomy-tree resolution and a
 * full allergen test matrix; this covers the UI-phase rules only:
 *   1. Declared allergen present (product-level tag OR ingredient-level tag)
 *      -> Avoid (with triggering rule)
 *   2. "May contain" / traces of a declared allergen -> Caution
 *   3. Unknown ingredient + any declared allergy -> Caution (fail conservative,
 *      never Safe — CLAUDE.md hard rule #2)
 *   4. Custom avoid-list ingredient match   -> Avoid
 *   5. Intolerance tag match                -> Caution
 *   6. Diet-pattern conflict, or not enough data to check the diet -> Caution
 *   7. Otherwise                            -> Safe
 */
export function deriveVerdict(product: VerdictProduct, profile: VerdictInput): VerdictResult {
  let result: VerdictResult = {
    verdict: 'safe',
    rule: 'No conflicts with your dietary profile',
  }

  const consider = (verdict: Verdict, rule: string) => {
    if (WORSE[verdict] > WORSE[result.verdict]) result = { verdict, rule }
  }

  // Every allergen comparison goes through canonical resolution. Raw tag
  // equality silently missed foreign-locale tags (`fr:lait` vs `en:milk`),
  // casing, plurals, and sub-species (`en:almonds` vs `en:nuts`) — each of
  // which produced a false "Safe" on a declared allergen.
  //
  // Three places can name an allergen, and all of them count: the product's own
  // tags, every ingredient INCLUDING the ones inside other ingredients, and the
  // full label text. Tags are often missing, and lists lose things when split.
  const ingredients = [...product.ingredients, ...(product.flatIngredients ?? [])]
  const declared = resolveAllergens(product.allergenTags)
  const fromIngredients = resolveAllergens(ingredients.flatMap((i) => [...i.allergenTags]))
  const fromLabel = new Set(allergensNamedIn(product.ingredientsRaw))
  const traces = resolveAllergens([
    ...(product.mayContainTags ?? []),
    ...(product.tracesTags ?? []),
    ...tracesNamedIn(product.ingredientsRaw),
  ])

  const containsAllergen = (tag: string): boolean => {
    const canonical = canonicalAllergen(tag)
    if (!canonical) return false
    return (
      declared.resolved.has(canonical) ||
      fromIngredients.resolved.has(canonical) ||
      fromLabel.has(canonical)
    )
  }
  const tracesAllergen = (tag: string): boolean => {
    const canonical = canonicalAllergen(tag)
    return canonical ? traces.resolved.has(canonical) : false
  }

  // Any allergen-ish tag we could not resolve, anywhere on the product.
  const unresolvedTags = [
    ...declared.unresolved,
    ...fromIngredients.unresolved,
    ...traces.unresolved,
  ]

  // 1 + 2: declared allergies
  for (const allergy of profile.allergies) {
    const label = allergenLabel(allergy.tag)
    if (containsAllergen(allergy.tag)) {
      consider('avoid', `Contains ${label.toLowerCase()} — your allergy`)
    } else if (tracesAllergen(allergy.tag)) {
      // A severe allergy plus cross-contamination is not a "maybe" — someone
      // who marked anaphylaxis should be told to put it back on the shelf.
      if (allergy.severity === 'severe') {
        consider('avoid', `May contain traces of ${label.toLowerCase()} — your severe allergy`)
      } else {
        consider('caution', `May contain traces of ${label.toLowerCase()} — your allergy`)
      }
    }
  }

  // 3: intolerances — same canonical matcher as allergies, and traces count.
  // Before the "could not verify" step: a definite hit is the more useful reason.
  for (const id of profile.intolerances) {
    const option = INTOLERANCE_OPTIONS.find((o) => o.id === id)
    if (!option) continue
    const hitTag = option.tags.find((tag) => containsAllergen(tag))
    if (hitTag) {
      consider(
        'caution',
        `Contains ${allergenLabel(hitTag).toLowerCase()} — your ${option.label.toLowerCase()} intolerance`,
      )
      continue
    }
    const traceTag = option.tags.find((tag) => tracesAllergen(tag))
    if (traceTag) {
      consider(
        'caution',
        `May contain traces of ${allergenLabel(traceTag).toLowerCase()} — your ${option.label.toLowerCase()} intolerance`,
      )
    }
  }

  // 4: conservative failure (CLAUDE.md hard rule #2). Anything we could not
  // positively verify, while the user has an allergy OR an intolerance, must
  // downgrade: "Safe" would be a guess either way.
  const watched = [
    ...profile.allergies.map((a) => a.tag),
    ...INTOLERANCE_OPTIONS.filter((o) => profile.intolerances.includes(o.id)).flatMap((o) => o.tags),
  ]
  if (watched.length > 0) {
    const because = profile.allergies.length > 0 ? 'allergies' : 'intolerances'
    // The full list knows more than the top level: a filling nobody recognises
    // is fine once its own ingredients are listed and recognised.
    const listed = product.flatIngredients?.length ? product.flatIngredients : product.ingredients
    const unknown = listed.find((i) => i.riskClass === 'unknown')
    const hidden = listed.flatMap((i) => {
      if (i.contentsListed) return []
      const often = allergensOftenIn(i.name)
      const match = watched.find((tag) => often.some((group) => group === canonicalAllergen(tag)))
      return match ? [{ name: i.name, tag: match }] : []
    })[0]

    if (listed.length === 0) {
      // No ingredient list. Absence of data must never be read as evidence of
      // absence, and a few allergen tags on their own do not prove the rest.
      consider(
        'caution',
        "We have no ingredient list for this product — check the physical label",
      )
    } else if (hidden) {
      consider(
        'caution',
        `${hidden.name} often contains ${allergenLabel(hidden.tag).toLowerCase()} — check the physical label`,
      )
    } else if (unknown) {
      consider(
        'caution',
        `${unknown.name} can't be fully verified — checked because of your ${because}`,
      )
    } else if (unresolvedTags.length > 0) {
      // An allergen tag we do not recognise could be the user's allergen under
      // a name we have not mapped yet.
      consider(
        'caution',
        `"${unresolvedTags[0]}" isn't an allergen we recognise — checked because of your ${because}`,
      )
    }
  }

  // 5: custom avoid list. Matches the allergen tags too, not just ingredient
  // text — a user tracking something outside the 14-allergen list was
  // previously on a strictly weaker path than a declared allergy.
  for (const term of profile.customAvoid) {
    const needle = term.trim().toLowerCase()
    if (!needle) continue
    // Word-boundary match so "at" does not fire on "oat base".
    const boundary = new RegExp(`\\b${needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i')
    const hit =
      ingredients.some((i) => boundary.test(i.name)) ||
      boundary.test(withoutTraces(product.ingredientsRaw ?? '')) ||
      boundary.test(product.name) ||
      containsAllergen(needle)
    if (hit) consider('avoid', `Contains ${term.trim()} — on your avoid list`)
  }

  // 6: diet patterns. A definite conflict in any chosen diet is the more useful
  // reason, so it is offered before "we could not check".
  const dietFindings = profile.dietPatterns.flatMap((id) => checkDiet(product, id) ?? [])
  const dietFinding = dietFindings.find((f) => f.kind === 'conflict') ?? dietFindings[0]
  if (dietFinding) consider('caution', dietFinding.rule)

  return result
}

/* ---------------------------------------------------------------------------
 * Zustand store (persisted to localStorage)
 * ------------------------------------------------------------------------- */

/**
 * Hydration status. This is a SAFETY signal, not a loading spinner: if the
 * stored profile cannot be read, the store falls back to empty — and an empty
 * profile makes `deriveVerdict` return "Safe for you" for everything, because
 * every allergy rule is skipped. That must never happen silently, so the UI
 * reads this and warns instead.
 */
export type ProfileHydration = 'pending' | 'ready' | 'failed'

/**
 * Where this device's profile stands relative to the account it is saved to.
 * Persisted together with the profile so the two can never disagree.
 */
export interface ProfileSyncMeta {
  /** Account this profile belongs to. null = only ever lived on this device. */
  ownerId: string | null
  /** True when there are edits the account has not received yet. */
  dirty: boolean
  /** `updated_at` of the account copy the local edits were made on top of. */
  baseUpdatedAt: string | null
}

const NO_SYNC: ProfileSyncMeta = { ownerId: null, dirty: false, baseUpdatedAt: null }

const EMPTY_PROFILE: VerdictInput = {
  allergies: [],
  intolerances: [],
  dietPatterns: [],
  customAvoid: [],
}

interface DietaryProfileState extends VerdictInput {
  hydration: ProfileHydration
  sync: ProfileSyncMeta
  /** Counts user edits, so a save can tell if anything changed mid-flight. */
  revision: number
  toggleAllergy: (tag: string) => void
  setAllergySeverity: (tag: string, severity: AllergySeverity) => void
  toggleIntolerance: (id: string) => void
  toggleDietPattern: (id: string) => void
  addCustomAvoid: (term: string) => void
  removeCustomAvoid: (term: string) => void
  /** The user has looked at a profile that failed to load and says it is right. */
  confirmReviewed: () => void
  /** Replace the profile with a copy from the account. Not a user edit. */
  adopt: (profile: VerdictInput, sync: ProfileSyncMeta) => void
  /** Update account bookkeeping only. */
  setSync: (patch: Partial<ProfileSyncMeta>) => void
  /** Forget everything on this device. */
  reset: () => void
}

/** What is written to localStorage. */
interface PersistedProfile extends VerdictInput {
  sync: ProfileSyncMeta
  /** An earlier load failed and the user has not reviewed the profile since. */
  needsReview: boolean
}

/**
 * Repairs a persisted profile into a shape the app can safely render.
 * Applied on EVERY load, not just on a version change: a malformed entry in a
 * current-version profile would otherwise reach `allergenLabel` and throw.
 */
function sanitizeProfile(raw: Partial<VerdictInput> | undefined): VerdictInput {
  const strings = (v: unknown): string[] =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
  return {
    allergies: Array.isArray(raw?.allergies)
      ? raw.allergies
          .filter(
            (a): a is AllergyEntry =>
              !!a && typeof a === 'object' && typeof (a as AllergyEntry).tag === 'string',
          )
          // An unrecognised severity is treated as the strictest one.
          .map((a) => (SEVERITIES.includes(a.severity) ? a : { ...a, severity: 'severe' as const }))
      : [],
    intolerances: strings(raw?.intolerances),
    dietPatterns: strings(raw?.dietPatterns),
    customAvoid: strings(raw?.customAvoid),
  }
}

function sanitizeSync(raw: Partial<ProfileSyncMeta> | undefined): ProfileSyncMeta {
  if (typeof raw?.ownerId !== 'string') return NO_SYNC
  return {
    ownerId: raw.ownerId,
    dirty: raw.dirty === true,
    baseUpdatedAt: typeof raw.baseUpdatedAt === 'string' ? raw.baseUpdatedAt : null,
  }
}

/** The profile fields alone, without store actions or bookkeeping. */
export function pickProfile(s: VerdictInput): VerdictInput {
  return {
    allergies: s.allergies,
    intolerances: s.intolerances,
    dietPatterns: s.dietPatterns,
    customAvoid: s.customAvoid,
  }
}

export const DIETARY_PROFILE_STORAGE_KEY = 'foodbuddy-dietary-profile'

export const useDietaryProfileStore = create<DietaryProfileState>()(
  persist(
    (set) => {
      /** Every user edit goes through here, so none can miss being saved. */
      const edit = (change: (s: DietaryProfileState) => Partial<VerdictInput> | null) =>
        set((s) => {
          const next = change(s)
          if (!next) return s
          return {
            ...next,
            revision: s.revision + 1,
            sync: s.sync.ownerId ? { ...s.sync, dirty: true } : s.sync,
          }
        })
      const toggled = (list: string[], id: string) =>
        list.includes(id) ? list.filter((x) => x !== id) : [...list, id]

      return {
        hydration: 'pending' as ProfileHydration,
        sync: NO_SYNC,
        revision: 0,
        ...EMPTY_PROFILE,

        toggleAllergy: (tag) =>
          edit((s) => ({
            allergies: s.allergies.some((a) => a.tag === tag)
              ? s.allergies.filter((a) => a.tag !== tag)
              : [...s.allergies, { tag, severity: 'moderate' as const }],
          })),

        setAllergySeverity: (tag, severity) =>
          edit((s) => ({
            allergies: s.allergies.map((a) => (a.tag === tag ? { ...a, severity } : a)),
          })),

        toggleIntolerance: (id) => edit((s) => ({ intolerances: toggled(s.intolerances, id) })),

        toggleDietPattern: (id) => edit((s) => ({ dietPatterns: toggled(s.dietPatterns, id) })),

        addCustomAvoid: (term) =>
          edit((s) => {
            const clean = term.trim()
            if (!clean || s.customAvoid.some((t) => t.toLowerCase() === clean.toLowerCase())) {
              return null
            }
            return { customAvoid: [...s.customAvoid, clean] }
          }),

        removeCustomAvoid: (term) =>
          edit((s) => ({ customAvoid: s.customAvoid.filter((t) => t !== term) })),

        confirmReviewed: () => set({ hydration: 'ready' }),

        adopt: (profile, sync) =>
          set({ ...sanitizeProfile(profile), sync, hydration: 'ready' }),

        setSync: (patch) => set((s) => ({ sync: { ...s.sync, ...patch } })),

        reset: () => set({ ...EMPTY_PROFILE, sync: NO_SYNC, hydration: 'ready' }),
      }
    },
    {
      name: DIETARY_PROFILE_STORAGE_KEY,
      version: 1,

      // Only persist data, never the actions or the hydration flag — a stored
      // `hydration: 'ready'` would defeat the whole point on the next boot.
      //
      // `needsReview` IS stored. Setting `hydration: 'failed'` makes persist
      // overwrite the corrupt value with a valid empty profile, so without it
      // the warning showed once and the next launch read "no allergies".
      partialize: (s): PersistedProfile => ({
        ...pickProfile(s),
        sync: s.sync,
        needsReview: s.hydration === 'failed',
      }),

      // Without a migrate fn, zustand DISCARDS state whose version differs and
      // silently continues with an empty profile. For allergy data that is a
      // safety failure, so every shape is repaired rather than dropped.
      migrate: (persisted) => {
        const raw = persisted as Partial<PersistedProfile> | undefined
        return {
          ...sanitizeProfile(raw),
          sync: sanitizeSync(raw?.sync),
          needsReview: raw?.needsReview === true,
        }
      },

      onRehydrateStorage: () => (state, error) => {
        // Rehydration runs synchronously inside create(), so the store const is
        // still in its temporal dead zone here — touching it directly throws a
        // ReferenceError that zustand swallows, and the status silently never
        // updates. Defer past creation.
        const stored = state as (DietaryProfileState & Partial<PersistedProfile>) | undefined
        const next: Partial<DietaryProfileState> =
          error || !stored
            ? // Corrupt/unreadable storage. Surface it — never pretend the user
              // simply has no allergies, because an empty profile makes every
              // product read "Safe for you".
              { hydration: 'failed' }
            : {
                hydration: stored.needsReview === true ? 'failed' : 'ready',
                ...sanitizeProfile(stored),
                sync: sanitizeSync(stored.sync),
              }
        queueMicrotask(() => useDietaryProfileStore.setState(next))
      },
    },
  ),
)
