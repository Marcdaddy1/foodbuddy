/**
 * Dietary profile store + verdict derivation.
 *
 * PRIVACY (CLAUDE.md hard rule #3): everything in this store is sensitive
 * health data. It must NEVER be sent to Sentry, PostHog, logs, or any
 * telemetry payload.
 *
 * What must always hold, and is unit-tested:
 *   - unknown or unparseable ingredient + anything to avoid => Caution, never
 *     Safe (CLAUDE.md hard rule #2)
 *   - no allergies set => "not checked", never Safe
 */
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { useShallow } from 'zustand/react/shallow'
import { canonicalAllergen, canonicalAllergenSet } from '../lib/allergens'
import { allergensNamedIn, allergensOftenIn, tracesNamedIn } from '../lib/allergen-scan'
import { matchAvoided, unmatchable } from '../lib/avoid-list'
import { checkDiet, type DietProduct } from '../lib/diet'
import { toWords } from '../lib/label-text'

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
  { tag: 'en:gluten', label: 'Wheat or gluten' },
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
  { id: 'lactose', label: 'Lactose intolerance', tags: ['en:milk'] },
  { id: 'gluten-sensitivity', label: 'Gluten sensitivity', tags: ['en:gluten'] },
  { id: 'soy', label: 'Soy intolerance', tags: ['en:soybeans'] },
  { id: 'sulphites', label: 'Sulphite sensitivity', tags: ['en:sulphur-dioxide-and-sulphites'] },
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

/** What a check can conclude. */
export type CheckedVerdict = 'safe' | 'caution' | 'avoid'
/** 'unchecked' = no allergies set, so there is nothing to conclude. Never saved. */
export type Verdict = CheckedVerdict | 'unchecked'

export interface VerdictInput {
  allergies: AllergyEntry[]
  intolerances: string[]
  dietPatterns: string[]
  customAvoid: string[]
  /** The user said they have no allergies. Kept on this phone only. */
  noAllergies?: boolean
}

export interface VerdictReason {
  verdict: 'caution' | 'avoid'
  /** e.g. "Contains milk — your allergy". */
  text: string
  /** Where it came from, when the ingredients on screen do not show it. */
  note?: string
}

export interface VerdictResult {
  verdict: Verdict
  /** The main reason in one line. */
  rule: string
  /** Every reason, worst first. Empty for Safe and Unchecked. */
  reasons: VerdictReason[]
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

/** True once the user has told us what to check for, even if that is "nothing". */
export function hasAnsweredAllergies(profile: VerdictInput): boolean {
  return (
    profile.noAllergies === true ||
    profile.allergies.length > 0 ||
    profile.intolerances.length > 0 ||
    profile.customAvoid.length > 0
  )
}

/**
 * What to say when nothing was found. "Safe" is a claim that we checked, so it
 * is only made when there was something to check against.
 */
function nothingFound(profile: VerdictInput): VerdictResult {
  const diets = DIET_PATTERN_OPTIONS.filter((o) => profile.dietPatterns.includes(o.id)).map((o) =>
    o.label.toLowerCase(),
  )
  if (!hasAnsweredAllergies(profile)) {
    return {
      verdict: 'unchecked',
      rule:
        diets.length > 0
          ? `It fits your ${diets.join(' and ')} diet, but no allergies are set, so we haven't checked for any.`
          : "No allergies are set, so we haven't checked this for you.",
      reasons: [],
    }
  }
  const nothingToCheck =
    profile.allergies.length + profile.intolerances.length + profile.customAvoid.length + diets.length === 0
  if (nothingToCheck) {
    return {
      verdict: 'unchecked',
      rule: 'You told us you have no allergies, so there was nothing to check.',
      reasons: [],
    }
  }
  return { verdict: 'safe', rule: 'No conflicts with your dietary profile', reasons: [] }
}

/** Order of reasons that share a verdict. Allergies rank by severity. */
const RANK = { diet: 1, unsure: 2, intolerance: 3, avoidList: 4, mild: 5, moderate: 6, severe: 7 } as const

interface Finding extends VerdictReason {
  rank: number
}

/**
 * Derive a verdict for a product against a profile.
 *
 * Pure and deterministic — no AI, no I/O (CLAUDE.md hard rule #1).
 *   1. Declared allergen in the product            -> Avoid
 *   2. "May contain" a declared allergen           -> Caution, or Avoid if asked
 *   3. Intolerance match or trace                  -> Caution
 *   4. Anything we could not check                 -> Caution (hard rule #2)
 *   5. Avoid-list match                            -> Avoid, trace -> Caution
 *   6. Diet conflict, or not enough data to check  -> Caution
 *   7. Nothing found                               -> Safe
 *   8. Nothing found and no allergies ever set     -> Unchecked, never Safe
 *
 * Every match is kept in `reasons`, worst first: someone with two allergies
 * needs to hear about both.
 */
export function deriveVerdict(product: VerdictProduct, profile: VerdictInput): VerdictResult {
  const findings: Finding[] = []
  const add = (rank: number, verdict: VerdictReason['verdict'], text: string, note?: string) => {
    findings.push({ rank, verdict, text, ...(note ? { note } : {}) })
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

  const inIngredients = (tag: string): boolean => {
    const canonical = canonicalAllergen(tag)
    return canonical
      ? fromIngredients.resolved.has(canonical) || fromLabel.has(canonical)
      : false
  }
  const containsAllergen = (tag: string): boolean => {
    const canonical = canonicalAllergen(tag)
    return canonical ? declared.resolved.has(canonical) || inIngredients(tag) : false
  }
  const tracesAllergen = (tag: string): boolean => {
    const canonical = canonicalAllergen(tag)
    return canonical ? traces.resolved.has(canonical) : false
  }
  /** Says where a match came from when the user cannot see it in the list. */
  const recordNote = (tag: string): string | undefined => {
    if (inIngredients(tag)) return undefined
    return ingredients.length > 0
      ? "Listed as an allergen in the product's record, but we can't see it in the ingredients. Check the label."
      : "Listed as an allergen in the product's record. We have no ingredient list to compare it with."
  }

  // Any allergen-ish tag we could not resolve, anywhere on the product.
  const unresolvedTags = [
    ...declared.unresolved,
    ...fromIngredients.unresolved,
    ...traces.unresolved,
  ]

  // 1 + 2: declared allergies
  for (const { tag, severity } of profile.allergies) {
    const label = allergenLabel(tag).toLowerCase()
    if (containsAllergen(tag)) {
      add(RANK[severity], 'avoid', `Contains ${label} — your allergy`, recordNote(tag))
    } else if (tracesAllergen(tag)) {
      // 'severe' is stored when the user says "may contain" should be Avoid.
      if (severity === 'severe') {
        add(RANK[severity], 'avoid', `May contain traces of ${label} — you set this to Avoid`)
      } else {
        add(RANK[severity], 'caution', `May contain traces of ${label} — your allergy`)
      }
    }
  }
  const allergyTags = new Set(profile.allergies.map((a) => canonicalAllergen(a.tag)))

  // 3: intolerances — same canonical matcher as allergies, and traces count.
  for (const id of profile.intolerances) {
    const option = INTOLERANCE_OPTIONS.find((o) => o.id === id)
    if (!option) continue
    // Already reported above as an allergy.
    const tags = option.tags.filter((tag) => !allergyTags.has(canonicalAllergen(tag)))
    const mine = `your ${option.label.toLowerCase()}`
    const hitTag = tags.find(containsAllergen)
    const traceTag = tags.find(tracesAllergen)
    if (hitTag) {
      add(RANK.intolerance, 'caution', `Contains ${allergenLabel(hitTag).toLowerCase()} — ${mine}`, recordNote(hitTag))
    } else if (traceTag) {
      add(RANK.intolerance, 'caution', `May contain traces of ${allergenLabel(traceTag).toLowerCase()} — ${mine}`)
    }
  }

  // 4: conservative failure (CLAUDE.md hard rule #2). Anything we could not
  // positively verify must downgrade: "Safe" would be a guess. The avoid list
  // counts too, because it is the only place for allergies outside the 14.
  const avoidTerms = profile.customAvoid.map((term) => term.trim()).filter(Boolean)
  const watched = [
    ...profile.allergies.map((a) => a.tag),
    ...INTOLERANCE_OPTIONS.filter((o) => profile.intolerances.includes(o.id)).flatMap((o) => o.tags),
    ...avoidTerms.flatMap((term) => canonicalAllergen(term) ?? []),
  ]
  if (watched.length + avoidTerms.length > 0) {
    const because =
      profile.allergies.length > 0
        ? 'allergies'
        : profile.intolerances.length > 0
          ? 'intolerances'
          : 'avoid list'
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
    const foreign = avoidTerms.length > 0 ? unmatchable(product) : null

    if (listed.length === 0) {
      // No ingredient list. Absence of data must never be read as evidence of
      // absence, and a few allergen tags on their own do not prove the rest.
      add(RANK.unsure, 'caution', 'We have no ingredient list for this product — check the physical label')
    } else if (hidden) {
      add(
        RANK.unsure,
        'caution',
        `${hidden.name} often contains ${allergenLabel(hidden.tag).toLowerCase()} — check the physical label`,
      )
    } else if (unknown) {
      add(RANK.unsure, 'caution', `${unknown.name} can't be fully verified — checked because of your ${because}`)
    } else if (unresolvedTags.length > 0) {
      // An allergen tag we do not recognise could be the user's allergen under
      // a name we have not mapped yet.
      add(
        RANK.unsure,
        'caution',
        `"${unresolvedTags[0]}" isn't an allergen we recognise — checked because of your ${because}`,
      )
    } else if (foreign) {
      add(
        RANK.unsure,
        'caution',
        `We couldn't compare "${foreign}" with your avoid list — check the physical label`,
      )
    }
  }

  // 5: custom avoid list. Matches the allergen tags too, not just ingredient text.
  for (const term of avoidTerms) {
    const canonical = canonicalAllergen(term)
    if (canonical && allergyTags.has(canonical)) continue // already reported above
    const match = matchAvoided(term, product)
    if (match === 'contains' || containsAllergen(term)) {
      add(
        RANK.avoidList,
        'avoid',
        `Contains ${term} — on your avoid list`,
        match === 'contains' ? undefined : recordNote(term),
      )
    } else if (match === 'traces' || tracesAllergen(term)) {
      add(RANK.avoidList, 'caution', `May contain traces of ${term} — on your avoid list`)
    } else if (match === 'unreadable') {
      add(RANK.unsure, 'caution', `We can't check labels for "${term}" — check the physical label`)
    }
  }

  // 6: diet patterns. A definite conflict in any chosen diet is the more useful
  // reason, so it is offered before "we could not check".
  const dietFindings = profile.dietPatterns.flatMap((id) => checkDiet(product, id) ?? [])
  const dietFinding = dietFindings.find((f) => f.kind === 'conflict') ?? dietFindings[0]
  if (dietFinding) add(RANK.diet, 'caution', dietFinding.rule)

  if (findings.length === 0) return nothingFound(profile)

  const verdict = findings.some((f) => f.verdict === 'avoid') ? 'avoid' : 'caution'
  const reasons = findings
    // Once the answer is Avoid, doubts and diets add noise, not information.
    .filter((f) => verdict === 'caution' || f.rank >= RANK.intolerance)
    .sort((a, b) => Number(b.verdict === 'avoid') - Number(a.verdict === 'avoid') || b.rank - a.rank)
    .map(({ rank: _rank, ...reason }) => reason)
  return { verdict, rule: reasons[0].text, reasons }
}

/**
 * The verdict to put on screen when the profile itself is in doubt (still
 * loading, unreadable, someone else's). Unknown allergies are never "Safe", and
 * never "no allergies set" either. A Caution or Avoid from what we do know stands.
 */
export function verdictWhenInDoubt(result: VerdictResult): VerdictResult {
  if (result.verdict !== 'safe' && result.verdict !== 'unchecked') return result
  return { verdict: 'caution', rule: 'We could not check this against your allergies', reasons: [] }
}

export const VERDICT_LABEL: Record<Verdict, string> = {
  safe: 'Safe for you',
  caution: 'Caution',
  avoid: 'Avoid',
  unchecked: 'Not checked',
}

/** What a screen reader hears, in the order the banner shows it. */
export function verdictSentence(result: VerdictResult): string {
  const reasons = result.reasons.length > 0 ? result.reasons.map((r) => r.text) : [result.rule]
  return [VERDICT_LABEL[result.verdict], ...reasons].map((s) => s.replace(/\.$/, '')).join('. ')
}

/* ---------------------------------------------------------------------------
 * Zustand store (persisted to localStorage)
 * ------------------------------------------------------------------------- */

/**
 * Hydration status. This is a SAFETY signal, not a loading spinner: if the
 * stored profile cannot be read, the store falls back to empty — and an empty
 * profile skips every allergy rule, so a known allergy would go
 * unmentioned. That must never happen silently, so the UI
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
  noAllergies: boolean
  hydration: ProfileHydration
  sync: ProfileSyncMeta
  /** Counts user edits, so a save can tell if anything changed mid-flight. */
  revision: number
  toggleAllergy: (tag: string) => void
  /** "I have no allergies". Choosing an allergy takes it back. */
  setNoAllergies: (none: boolean) => void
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
  noAllergies: boolean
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
        noAllergies: false,

        setNoAllergies: (none) =>
          set((s) => ({ noAllergies: none && s.allergies.length === 0 })),

        toggleAllergy: (tag) =>
          edit((s) => ({
            noAllergies: false,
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
            // "kiwi, banana" is two things to look for.
            const next = [...s.customAvoid]
            for (const clean of term.split(/[,;\n]/).map((t) => t.trim()).filter(Boolean)) {
              if (!next.some((t) => t.toLowerCase() === clean.toLowerCase())) next.push(clean)
            }
            return next.length > s.customAvoid.length ? { customAvoid: next } : null
          }),

        removeCustomAvoid: (term) =>
          edit((s) => ({ customAvoid: s.customAvoid.filter((t) => t !== term) })),

        confirmReviewed: () => set({ hydration: 'ready' }),

        adopt: (profile, sync) =>
          set((s) => ({
            ...sanitizeProfile(profile),
            sync,
            hydration: 'ready',
            // One person's "none" must never answer for another.
            noAllergies:
              s.noAllergies && s.sync.ownerId === sync.ownerId && profile.allergies.length === 0,
          })),

        setSync: (patch) => set((s) => ({ sync: { ...s.sync, ...patch } })),

        reset: () =>
          set({ ...EMPTY_PROFILE, noAllergies: false, sync: NO_SYNC, hydration: 'ready' }),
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
        noAllergies: s.noAllergies === true,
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
          noAllergies: raw?.noAllergies === true,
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
              // simply has no allergies.
              { hydration: 'failed' }
            : {
                hydration: stored.needsReview === true ? 'failed' : 'ready',
                ...sanitizeProfile(stored),
                noAllergies: stored.noAllergies === true,
                sync: sanitizeSync(stored.sync),
              }
        queueMicrotask(() => useDietaryProfileStore.setState(next))
      },
    },
  ),
)

/** The profile every verdict on screen is worked out from. */
export function useVerdictProfile(): VerdictInput {
  return useDietaryProfileStore(
    useShallow((s) => ({ ...pickProfile(s), noAllergies: s.noAllergies })),
  )
}
