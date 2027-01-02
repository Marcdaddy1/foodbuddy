/**
 * Matching the user's own avoid list against a product.
 *
 * Pure, deterministic word matching (CLAUDE.md hard rule #1). People use this
 * list for allergies outside the main 14, so it fails the same way the allergy
 * check does: when we cannot tell, we say so (hard rule #2).
 *
 * Avoid words are typed in English, but labels are not always English. We match
 * on Open Food Facts' own ids ("en:sugar" for "azúcar") when a product has
 * them, and `unmatchable` reports any ingredient we could not compare.
 */
import { NEUTRAL_WORDS, PLANT_WORDS, type DietIngredient, type DietProduct } from './diet'
import { END, START, toWords, withoutTraces } from './label-text'

export interface AvoidProduct extends DietProduct {
  name: string
  mayContainTags?: ReadonlyArray<string>
  tracesTags?: ReadonlyArray<string>
}

/* ---------------------------------------------------------------------------
 * Singular and plural
 * ------------------------------------------------------------------------- */

function singulars(word: string): string[] {
  const out: string[] = []
  if (/[^aeiou]ies$/.test(word)) out.push(`${word.slice(0, -3)}y`) // cherries
  if (/(?:ch|sh|x|ss|zz|o)es$/.test(word)) out.push(word.slice(0, -2)) // tomatoes
  if (/ves$/.test(word)) out.push(`${word.slice(0, -3)}f`) // leaves
  if (/[^s]s$/.test(word) && !/(?:us|is)$/.test(word)) out.push(word.slice(0, -1)) // olives
  return out
}

function plurals(word: string): string[] {
  if (/[^aeiou]y$/.test(word)) return [`${word.slice(0, -1)}ies`]
  if (/(?:ch|sh|x|s|z)$/.test(word)) return [`${word}es`]
  if (/o$/.test(word)) return /(?:tomat|potat|mang)o$/.test(word) ? [`${word}es`, `${word}s`] : [`${word}s`, `${word}es`]
  if (/[^f]f$/.test(word)) return [`${word.slice(0, -1)}ves`, `${word}s`]
  return [`${word}s`]
}

/** Codes and abbreviations ("e471", "msg") have no plural worth guessing. */
const hasForms = (word: string) => word.length >= 3 && !/\d/.test(word)

/** Every spelling we look for. Odd extras ("olif") do no harm: no label has them. */
function forms(word: string): string[] {
  if (!hasForms(word)) return [word]
  const single = singulars(word)
  return [...new Set([word, ...single, ...(single.length > 0 ? single : [word]).flatMap(plurals)])]
}

/** The other spelling an avoid word also finds ("tomato" -> "tomatoes"). */
export function otherForm(term: string): string | null {
  const clean = term.trim()
  const word = /[a-z]+$/i.exec(clean)?.[0] ?? ''
  if (!hasForms(word) || word === word.toUpperCase()) return null
  const lower = word.toLowerCase()
  const other = singulars(lower)[0] ?? plurals(lower)[0]
  return `${clean.slice(0, clean.length - word.length)}${other}`.toLowerCase()
}

/* ---------------------------------------------------------------------------
 * Matching
 * ------------------------------------------------------------------------- */

/**
 * What to look for, and the phrases that say it is NOT there ("no added sugar").
 * Null when the term has letters we cannot read.
 */
function patternFor(term: string): { re: RegExp; absent: RegExp } | null {
  const phrases = toWords(term)
    .split('|')
    .map((phrase) => phrase.replace(/^-+|-+$/g, ''))
    .filter(Boolean)
  if (phrases.length === 0 || phrases.some((p) => p.includes('unreadable'))) return null
  const any = phrases.map((phrase) => {
    const words = phrase.split('-')
    const last = words.pop() ?? ''
    return [...words, `(?:${forms(last).join('|')})`].join('-')
  })
  const word = `(?:${any.join('|')})`
  return {
    re: new RegExp(`${START}${word}${END}`),
    absent: new RegExp(`${START}(?:(?:no|without|zero)-(?:added-)?${word}|${word}-free(?!-range))${END}`, 'g'),
  }
}

const englishIds = (tags: ReadonlyArray<string | null | undefined>) =>
  tags.filter((tag): tag is string => !!tag && tag.startsWith('en:'))

const allIngredients = (product: AvoidProduct): DietIngredient[] => [
  ...product.ingredients,
  ...(product.flatIngredients ?? []),
]

export type AvoidMatch = 'contains' | 'traces' | 'unreadable' | null

export function matchAvoided(term: string, product: AvoidProduct): AvoidMatch {
  const ingredients = allIngredients(product)
  const label = product.ingredientsRaw ?? ''
  const pattern = patternFor(term)
  if (!pattern) {
    // A word in letters we cannot fold still matches a label printed the same way.
    const needle = term.trim().toLowerCase()
    const printed = [label, product.name, ...ingredients.map((i) => i.name)].join('|').toLowerCase()
    return needle && printed.includes(needle) ? 'contains' : 'unreadable'
  }

  const found = (texts: string[]) => 
    texts.some((text) => pattern.re.test(toWords(text).replace(pattern.absent, '|')))
  const contents = [
    product.name,
    withoutTraces(label),
    ...ingredients.map((i) => i.name),
    ...englishIds(ingredients.map((i) => i.offId)),
    ...englishIds(product.additiveTags ?? []),
  ]
  if (found(contents)) return 'contains'
  const traces = [label, ...englishIds([...(product.tracesTags ?? []), ...(product.mayContainTags ?? [])])]
  return found(traces) ? 'traces' : null
}

/* ---------------------------------------------------------------------------
 * Can this label be compared with English words at all?
 * ------------------------------------------------------------------------- */

/** English label words the diet lists do not cover. */
const MORE_ENGLISH = new Set(
  `
  milk milkfat buttermilk butter butterfat butteroil cheese cream whey casein caseinate lactose yogurt yoghurt skyr
  kefir ghee curd quark mozzarella cheddar parmesan parmigiano reggiano ricotta mascarpone emmental emmentaler gouda
  feta pecorino romano goat ewe sheep cow
  egg yolk albumen nut brazil macadamia pine tree tahini honey wholewheat wheatgerm wheatberry wheatberries durum
  bulgur couscous buckwheat sorghum flax bread breadcrumb sourdough dough cereal grain teff
  fish haddock mackerel cod salmon tuna hake halibut plaice pollock pollack alaska sardine pilchard herring sprat trout
  anchovy prawn shrimp crab lobster langoustine crayfish mussel oyster squid octopus cuttlefish clam scallop cockle
  whelk crustacean mollusc
  beef pork lamb mutton veal venison chicken turkey duck goose rabbit ham bacon gammon meat poultry gelatine gelatin
  lard suet tallow dripping liver stock
  sulphite sulfite sulphites sulfites sulphur sulfur metabisulphite metabisulfite lupin
  solids mass liquor maple gooseberry golden savoy chinese broad navy mung nigella cassia root passion chillipepper
  chilipepper citronella elderflower beansprout chestnut puy pod citrus beechwood candy soda stem shoot
  rennet lactase culture cultures ferment lactobacillus bifidobacterium bifidobacteria streptococcus bulgaricus
  thermophilus acidophilus bifidus lactis casei rhamnosus plantarum
  mono tri diglyceride diglycerides monoglyceride monoglycerides aspartame acesulfame sucralose saccharin neotame
  vanillin polyphosphate triphosphate pyrophosphate diphosphate tricalcium trisodium dipotassium disodium monosodium
  silicon titanium carbon dioxide carbonic propionate erythorbate lactate gluconate glucono delta lactone inosinate
  guanylate glutamate ribonucleotide ribonucleotides ammonium phospholipid phospholipids caffeine taurine
  methylcellulose carboxymethyl hydroxypropyl methyl polydextrose gellan konjac carob iodide iodate pantothenic
  pyridoxine cyanocobalamin selenium cysteine norbixin bixin nigari glycerol glycerine glycerin glycoside glycosides
  stanol sterol ester edta tocopherol ascorbyl palmitate invertase sulfate ergocalciferol carotene hydrogen annato
  calciumcitrate oligofructose salvia hispanica freekeh
  fatty treatment improver anti caking anticaking firming glazing bulking pasteurised pasteurized skimmed skim semi
  homogenised fermented cultured live active inactive full fullfat medium soft hard mature skin on boneless fillet
  flake flaked pearl british english irish scottish cornish italian french spanish greek argentinian californian
  canada jersey turkish belgium eu uk usa ue free range high hi oleic cooking unsalted salted unsweetened sweetened
  clarified anhydrous certified sustainable select shelled blanched halves kibbled cut sprouted pregelatinised
  partially fully inverted distilled instant edible lean enzymatically produced made using prepared added desiccated
  whipping single double condensed quick individually isolated pdo drinking colouring coloring color by per slow
  sundried sunblushed liquid rich hulled reground yorkshire naturally occurring contain variable infused coated
  base isolate hydrolysate permeate preparation hydrolyzed iodized stabilizer seasoning based vegetarian product chunk
  crispie crispies crisp crisps crisped chip chips barbecue bbq modena exhausted plantation
`.split(/\s+/).filter(Boolean),
)

/** Spelled the same in the diet lists, but not English. */
const NOT_ENGLISH = new Set(['pois'])

function isEnglishWord(word: string): boolean {
  if (word.length < 2 || /\d/.test(word)) return true
  return [word, ...singulars(word)].some(
    (w) => !NOT_ENGLISH.has(w) && (PLANT_WORDS.has(w) || NEUTRAL_WORDS.has(w) || MORE_ENGLISH.has(w)),
  )
}

/** Exported for the word-list test. */
export const nonEnglishWords = (text: string): string[] =>
  toWords(withoutTraces(text)).split(/[-|]/).filter((word) => word && !isEnglishWord(word))

/**
 * The first ingredient we cannot compare with an English word, or null.
 * Ingredients that list their own contents are skipped: the contents are checked.
 */
export function unmatchable(product: AvoidProduct): string | null {
  const listed = product.flatIngredients?.length ? product.flatIngredients : product.ingredients
  const odd = listed.find(
    (i) => !i.contentsListed && !i.offId?.startsWith('en:') && nonEnglishWords(i.name).length > 0,
  )
  return odd?.name ?? null
}
