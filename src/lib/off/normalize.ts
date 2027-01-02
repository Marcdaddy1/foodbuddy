/**
 * Open Food Facts normalizer.
 *
 * Turns messy OFF API payloads (and cached Supabase `products` rows) into the
 * app's NormalizedProduct shape. Everything here is pure and deterministic —
 * no network, no clocks — so the same payload always normalizes identically
 * (the scoring engine depends on that).
 */
import { z } from 'zod'
import type { NutrimentsPer100, ScoringInput } from '../scoring'
import type { Tables } from '../database.types'
import { allergensNamedIn, tracesNamedIn } from '../allergen-scan'
import { translateLabel } from '../label-scripts'
import {
  contentsAreListed,
  isOnlyDescription,
  isRecipeFood,
  isRecognisedText,
  isUndisclosed,
  parseIngredientText,
  type LabelEntry,
} from './ingredient-text'
import type { NormalizedIngredient, NormalizedProduct, RiskClass } from './types'

/* ---------------------------------------------------------------------------
 * Zod schemas — deliberately loose: OFF fields drift, numbers arrive as
 * strings, and half the fields are missing on sparse products. We validate
 * the envelope strictly (so garbage is a parse error, not a crash later) and
 * coerce field-by-field.
 * ------------------------------------------------------------------------- */

/** OFF returns numbers, numeric strings, or garbage. -> number | null */
const looseNumber = z
  .union([z.number(), z.string()])
  .optional()
  .nullable()
  .transform((v) => {
    if (v === null || v === undefined) return null
    const n = typeof v === 'number' ? v : Number(v)
    return Number.isFinite(n) ? n : null
  })

const looseString = z
  .union([z.string(), z.number()])
  .optional()
  .nullable()
  .transform((v) => (v === null || v === undefined ? null : String(v).trim() || null))

const tagArray = z
  .array(z.unknown())
  .optional()
  .nullable()
  .transform((arr) =>
    (arr ?? []).filter((t): t is string => typeof t === 'string' && t.length > 0),
  )

const offIngredientSchema = z
  .object({
    id: looseString,
    text: looseString,
    is_in_taxonomy: looseNumber,
    ingredients: z.unknown().optional(),
  })
  .loose()

export const offProductSchema = z
  .object({
    code: looseString,
    product_name: looseString,
    brands: looseString,
    categories_tags: tagArray,
    ingredients_text: looseString,
    ingredients: z.array(offIngredientSchema).optional().nullable(),
    nutriments: z.record(z.string(), z.unknown()).optional().nullable(),
    nova_group: looseNumber,
    additives_tags: tagArray,
    allergens_tags: tagArray,
    traces_tags: tagArray,
    last_modified_t: looseNumber,
  })
  .loose()

export const offResponseSchema = z
  .object({
    status: z.union([z.number(), z.string()]).optional().nullable(),
    status_verbose: looseString,
    code: looseString,
    product: offProductSchema.optional().nullable(),
  })
  .loose()

export type OffProduct = z.infer<typeof offProductSchema>
export type OffResponse = z.infer<typeof offResponseSchema>

/* ---------------------------------------------------------------------------
 * Nutriments
 * ------------------------------------------------------------------------- */

function num(obj: Record<string, unknown>, key: string): number | null {
  const v = obj[key]
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN
  return Number.isFinite(n) ? n : null
}

/**
 * Map an OFF `nutriments` object (per-100g keys) to the scoring contract.
 * Fallbacks: kcal from kJ (`energy_100g`), salt from sodium (x2.5).
 * Keys starting with "_" are reserved app metadata (see cache-product) and ignored.
 */
export function nutrimentsFromOff(raw: unknown): NutrimentsPer100 {
  const obj: Record<string, unknown> =
    raw !== null && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {}

  let energyKcal = num(obj, 'energy-kcal_100g')
  if (energyKcal === null) {
    const kj = num(obj, 'energy_100g') ?? num(obj, 'energy-kj_100g')
    if (kj !== null) energyKcal = Math.round((kj / 4.184) * 10) / 10
  }

  let salt = num(obj, 'salt_100g')
  if (salt === null) {
    const sodium = num(obj, 'sodium_100g')
    if (sodium !== null) salt = Math.round(sodium * 2.5 * 1000) / 1000
  }

  return {
    energyKcal,
    fat: num(obj, 'fat_100g'),
    saturatedFat: num(obj, 'saturated-fat_100g'),
    carbohydrates: num(obj, 'carbohydrates_100g'),
    sugars: num(obj, 'sugars_100g'),
    proteins: num(obj, 'proteins_100g'),
    salt,
    fiber: num(obj, 'fiber_100g'),
  }
}

/* ---------------------------------------------------------------------------
 * Ingredient classification (best-effort, conservative)
 * ------------------------------------------------------------------------- */

/** E-number or common additive-role words. */
const ADDITIVE_RE =
  /\be\d{3}[a-z]?\b|emulsifier|stabili[sz]er|preservative|colou?r\b|colou?ring|acidity regulator|antioxidant|thickener|sweetener|raising agent|anti-caking|humectant|vanillin|aspartame|acesulfame|sucralose|nitrite|nitrate|phosphoric acid|caramel colou?r|glucose-fructose|high.fructose/i

const CONTROVERSIAL_RE = /palm oil|palm fat|huile de palme|hydrogenated|shortening/i

/** Grains, pulses and starches whose flour is naturally gluten-free. */
const GLUTEN_FREE_FLOUR_SOURCE =
  '(?:rice|corn|maize|potato|tapioca|cassava|manioc|buckwheat|chickpea|gram|lentil|pea|bean|soya?|soybean|lupin|almond|coconut|hazelnut|chestnut|peanut|nut|sorghum|millet|teff|quinoa|amaranth|banana|plantain|linseed|flaxseed|arrowroot|carob|locust|guar)s?(?:[ -](?:seed|bean|kernel)s?)?'

/**
 * Flour that is not wheat: "rice flour", "corn (maize) flour", "flour (rice)",
 * "flour from maize". "Flour treatment agent" is an additive, not a flour.
 */
const NON_WHEAT_FLOUR_RE = new RegExp(
  `\\b${GLUTEN_FREE_FLOUR_SOURCE}\\)?[ -]+flours?\\b|\\bflours?[ -]*(?:\\(|from |of )${GLUTEN_FREE_FLOUR_SOURCE}\\b|\\bflour[ -]treatment\\b`,
  'gi',
)

/** "Farine" and friends on their own: wheat, exactly like bare "flour". */
const BARE_FLOUR_RE = /^(?:farines?|mehl|farin[ah]a?|harina|bloem|meel)\b[\s\d%(),.]*$/i

/**
 * True when an ingredient is flour with no gluten-free source named.
 *
 * WHY: on a UK label bare "flour" is wheat flour, and OFF records it as
 * `en:flour` with no allergen. Treating that as benign gave a false Safe to
 * someone with a gluten allergy. Any flour we cannot place counts as gluten
 * (CLAUDE.md hard rule #2). The label text wins over the OFF id when it names
 * a flour, because it is the more specific of the two.
 */
function isWheatFlour(name: string, offId: string | null): boolean {
  const source = /\bflours?\b/i.test(name) ? name : (offId ?? '')
  if (BARE_FLOUR_RE.test(name.trim())) return true
  return /\bflours?\b/i.test(source.replace(NON_WHEAT_FLOUR_RE, ' '))
}

/**
 * Classify one ingredient. Conservative default: if OFF did NOT recognize the
 * ingredient (no taxonomy id) and no rule matches, it is "unknown" — which,
 * combined with a declared allergy, downgrades the verdict to Caution
 * (CLAUDE.md hard rule #2). OFF-recognized ingredients default to benign.
 */
export function classifyIngredient(
  label: string,
  offId: string | null,
): { riskClass: RiskClass; allergenTags: string[] } {
  const name = translateLabel(label)
  const found = new Set<string>([...allergensNamedIn(offId), ...allergensNamedIn(name)])
  if (isWheatFlour(name, offId)) found.add('en:gluten')
  const allergenTags = [...found]

  const riskClass = classifyNonAllergen(name, offId)
  if (allergenTags.length === 0) return { riskClass, allergenTags }
  // Knowing one allergen in an unverified ingredient does not verify the rest:
  // Worcestershire sauce is fish, but may hold gluten too. Keep it unknown so
  // every OTHER declared allergy still gets a Caution.
  return { riskClass: riskClass === 'unknown' ? 'unknown' : 'allergen', allergenTags }
}

function classifyNonAllergen(name: string, offId: string | null): RiskClass {
  const haystack = `${offId ?? ''} ${name}`
  if (isUndisclosed(haystack) || isRecipeFood(name)) return 'unknown'
  // Without an OFF id the text is all we have, so all of it must be known.
  if (!offId && !isRecognisedText(name)) return 'unknown'
  if (ADDITIVE_RE.test(haystack)) return 'additive'
  if (CONTROVERSIAL_RE.test(haystack)) return 'controversial'
  return 'benign'
}

/**
 * The OFF id, but only when it means something.
 *
 * WHY: OFF hands out an id even to text it does not recognise ("nl:Soep
 * poeder", `is_in_taxonomy: 0`), so an id alone proves nothing. When the flag
 * is missing we need to know the words ourselves.
 */
function trustedOffId(id: string | null, name: string, inTaxonomy: number | null): string | null {
  if (!id || inTaxonomy === 0) return null
  if (inTaxonomy !== null) return id
  const anyKnownWord = `${id} ${name}`.split(/[^\p{L}]+/u).some((w) => w.length > 2 && isRecognisedText(`salt ${w}`))
  return anyKnownWord ? id : null
}

/** Split a label ingredients string into ingredients, contents included. */
export function splitIngredientsText(text: string): string[] {
  return parseIngredientText(text).map((entry) => entry.text)
}

/** One entry per ingredient, including the ones inside other ingredients. */
function flattenLabel(entries: readonly LabelEntry[]): NormalizedIngredient[] {
  return entries.flatMap((entry): NormalizedIngredient[] => {
    const contents = flattenLabel(entry.contents)
    if (isOnlyDescription(entry.name)) return contents
    const listed = entry.closed && contentsAreListed(entry.name, entry.contents.map((c) => c.name))
    return [ingredient(entry.name, null, listed), ...contents]
  })
}

/** Listed contents speak for the mixture, so its name need not be recognised. */
function ingredient(name: string, offId: string | null, contentsListed: boolean): NormalizedIngredient {
  const classified = classifyIngredient(name, offId)
  if (!contentsListed) return { name, offId, ...classified }
  const known = classified.riskClass !== 'unknown'
  return {
    name,
    offId,
    allergenTags: classified.allergenTags,
    riskClass: known ? classified.riskClass : classified.allergenTags.length > 0 ? 'allergen' : 'benign',
    contentsListed: true,
  }
}

/** The label as a short list for the screen, and the full list for the verdict. */
function ingredientsFromText(text: string | null) {
  const entries = text ? parseIngredientText(text) : []
  return {
    ingredients: entries
      .filter((entry) => !isOnlyDescription(entry.text))
      .map((entry): NormalizedIngredient => {
        const own = flattenLabel([{ ...entry }])[0] ?? ingredient(entry.name, null, false)
        const allergenTags = [...new Set([...own.allergenTags, ...allergensNamedIn(entry.text)])]
        const riskClass = allergenTags.length > 0 && own.riskClass !== 'unknown' ? 'allergen' : own.riskClass
        return { ...own, name: entry.text, allergenTags, riskClass }
      }),
    flatIngredients: flattenLabel(entries),
  }
}

/** Names directly inside an OFF ingredient. */
function offContents(nested: unknown): string[] {
  if (!Array.isArray(nested)) return []
  return nested.flatMap((entry: unknown) => {
    const parsed = offIngredientSchema.safeParse(entry)
    return parsed.success ? [offName(parsed.data.text, parsed.data.id) ?? []].flat() : []
  })
}

const offName = (text: string | null, id: string | null): string | null =>
  text ?? id?.replace(/^[a-z]{2,3}:/, '').replace(/-/g, ' ') ?? null

/** OFF nests at most a few levels; the cap only guards against a broken payload. */
const MAX_INGREDIENT_DEPTH = 10

/** Flattens OFF's nested ingredient tree, so the milk inside a filling is seen. */
function flattenOffIngredients(list: unknown, depth = 0): NormalizedIngredient[] {
  if (!Array.isArray(list) || depth > MAX_INGREDIENT_DEPTH) return []
  return list.flatMap((entry: unknown): NormalizedIngredient[] => {
    const parsed = offIngredientSchema.safeParse(entry)
    if (!parsed.success) return []
    const { id, text, is_in_taxonomy: inTaxonomy, ingredients: nested } = parsed.data
    const name = offName(text, id)
    const children = flattenOffIngredients(nested, depth + 1)
    if (!name) return children
    const offId = trustedOffId(id, name, inTaxonomy)
    // "origine France" is a note about the ingredient, not one of its own.
    if (!offId && isOnlyDescription(name)) return children
    return [ingredient(name, offId, contentsAreListed(name, offContents(nested))), ...children]
  })
}

function ingredientsFromOff(product: OffProduct): NormalizedIngredient[] {
  return (product.ingredients ?? []).flatMap((ing) => {
    const name = offName(ing.text, ing.id)
    if (!name) return []
    const offId = trustedOffId(ing.id, name, ing.is_in_taxonomy)
    return [ingredient(name, offId, contentsAreListed(name, offContents(ing.ingredients)))]
  })
}

/** Best-effort "may contain …" extraction from raw label text. */
export function tracesFromText(text: string | null): string[] {
  return tracesNamedIn(text)
}

/** Best-effort E-number extraction (used for cached rows without additive tags). */
export function additiveTagsFromText(text: string | null): string[] {
  if (!text) return []
  const tags = new Set<string>()
  for (const m of text.matchAll(/\be(\d{3}[a-z]?)\b/gi)) {
    tags.add(`en:e${m[1].toLowerCase()}`)
  }
  return [...tags]
}

/* ---------------------------------------------------------------------------
 * Shared helpers
 * ------------------------------------------------------------------------- */

/** Strip the locale prefix from taxonomy tags ("en:carbonated-drinks" → "carbonated-drinks"). */
export function stripLocale(tag: string): string {
  return tag.replace(/^[a-z]{2,3}:/, '')
}

function normalizeNova(value: number | null): 1 | 2 | 3 | 4 | null {
  return value === 1 || value === 2 || value === 3 || value === 4 ? value : null
}

/** OFF dates are seconds since 1970. */
function isoFromSeconds(seconds: number | null): string | null {
  if (!seconds || seconds <= 0) return null
  const date = new Date(seconds * 1000)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

const ALLERGEN_TAG_RE = /^[a-z]{2,3}:/

function cleanTagList(tags: string[]): string[] {
  return [...new Set(tags.filter((t) => ALLERGEN_TAG_RE.test(t)))]
}

/* ---------------------------------------------------------------------------
 * OFF payload → NormalizedProduct
 * ------------------------------------------------------------------------- */

/**
 * Normalize a parsed OFF product. `fetchedAt` is injected by the caller so
 * this function stays clock-free (deterministic, testable).
 */
export function normalizeOffProduct(
  barcode: string,
  product: OffProduct,
  fetchedAt: string,
): NormalizedProduct {
  const name = product.product_name ?? product.brands ?? 'Unknown product'
  const brand = product.brands?.split(',')[0]?.trim() ?? ''
  const ingredientsRaw = product.ingredients_text ?? null
  const structured = ingredientsFromOff(product)
  // No list from OFF: read the label text ourselves.
  const { ingredients, flatIngredients } =
    structured.length > 0
      ? { ingredients: structured, flatIngredients: flattenOffIngredients(product.ingredients) }
      : ingredientsFromText(ingredientsRaw)

  return {
    barcode: product.code ?? barcode,
    name,
    brand,
    categories: product.categories_tags.map(stripLocale),
    ingredientsRaw,
    ingredients,
    flatIngredients,
    nutriments: nutrimentsFromOff(product.nutriments ?? {}),
    novaGroup: normalizeNova(product.nova_group),
    additiveTags: cleanTagList(product.additives_tags),
    allergenTags: cleanTagList(product.allergens_tags),
    tracesTags: cleanTagList(
      product.traces_tags.length > 0 ? product.traces_tags : tracesFromText(ingredientsRaw),
    ),
    recordUpdatedAt: isoFromSeconds(product.last_modified_t),
    fetchedAt,
    source: 'off',
    stale: false,
    supabaseProductId: null,
  }
}

/* ---------------------------------------------------------------------------
 * Supabase products row → NormalizedProduct
 * ------------------------------------------------------------------------- */

export type ProductRow = Tables<'products'>

/**
 * Map a cached Supabase `products` row into the same NormalizedProduct shape.
 *
 * The products table has no additive/traces columns, so the cache-product
 * edge function stashes them inside the nutriments jsonb under reserved
 * "_additives_tags" / "_traces_tags" keys, and the record date under
 * "_last_modified_t". Rows written before that (e.g. the
 * seed rows) fall back to best-effort extraction from ingredients_raw.
 */
export function normalizedFromProductRow(row: ProductRow, stale: boolean): NormalizedProduct {
  const nutrimentsObj: Record<string, unknown> =
    row.nutriments !== null && typeof row.nutriments === 'object' && !Array.isArray(row.nutriments)
      ? (row.nutriments as Record<string, unknown>)
      : {}

  const stashedAdditives = Array.isArray(nutrimentsObj['_additives_tags'])
    ? (nutrimentsObj['_additives_tags'] as unknown[]).filter((t): t is string => typeof t === 'string')
    : null
  const stashedTraces = Array.isArray(nutrimentsObj['_traces_tags'])
    ? (nutrimentsObj['_traces_tags'] as unknown[]).filter((t): t is string => typeof t === 'string')
    : null

  const { ingredients, flatIngredients } = ingredientsFromText(row.ingredients_raw)

  return {
    barcode: row.barcode,
    name: row.name ?? 'Unknown product',
    brand: row.brand ?? '',
    categories: row.categories.map(stripLocale),
    ingredientsRaw: row.ingredients_raw,
    ingredients,
    flatIngredients,
    nutriments: nutrimentsFromOff(nutrimentsObj),
    novaGroup: normalizeNova(row.nova_group),
    additiveTags: cleanTagList(stashedAdditives ?? additiveTagsFromText(row.ingredients_raw)),
    allergenTags: cleanTagList(row.allergen_tags),
    tracesTags: cleanTagList(stashedTraces ?? tracesFromText(row.ingredients_raw)),
    recordUpdatedAt: isoFromSeconds(num(nutrimentsObj, '_last_modified_t')),
    fetchedAt: row.off_last_fetched_at ?? row.updated_at,
    source: 'supabase-cache',
    stale,
    supabaseProductId: row.id,
  }
}

/* ---------------------------------------------------------------------------
 * NormalizedProduct → scoring input (frozen contract)
 * ------------------------------------------------------------------------- */

export function normalizedToScoringInput(product: NormalizedProduct): ScoringInput {
  return {
    nutriments: product.nutriments,
    novaGroup: product.novaGroup,
    additiveTags: product.additiveTags,
    categories: product.categories,
  }
}
