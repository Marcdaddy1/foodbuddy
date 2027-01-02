/**
 * ALLERGEN MATRIX — release gate (CLAUDE.md hard rule #4).
 *
 * This suite exists because an audit found that every case in the original
 * tests used byte-exact `en:` tags produced by our own picker, so a whole class
 * of real-world data shapes returned a false "Safe for you":
 *
 *   fr:lait / de:milch  (foreign locale)      -> was Safe with a milk allergy
 *   en:Milk / EN:MILK   (casing)              -> was Safe
 *   en:milks / en:dairy (plural / synonym)    -> was Safe
 *   en:almonds          (sub-species of nuts) -> was Safe
 *   no data at all      (empty product)       -> was Safe
 *
 * The governing rule (hard rule #2) is that anything we cannot positively
 * verify must NOT come back Safe. A false Avoid is an inconvenience; a false
 * Safe is an allergic reaction.
 *
 * Do not weaken a case here to make a change pass. Fix the matcher.
 */
import { describe, expect, it } from 'vitest'
import { ALLERGEN_WORDS, canonicalAllergen } from '../lib/allergens'
import {
  classifyIngredient,
  normalizedFromProductRow,
  normalizeOffProduct,
  offProductSchema,
  type ProductRow,
} from '../lib/off/normalize'
import { deriveVerdict, type VerdictInput, type VerdictProduct } from './dietary-profile'

const NO_PROFILE: VerdictInput = {
  allergies: [],
  intolerances: [],
  dietPatterns: [],
  customAvoid: [],
}

const withAllergy = (tag: string, severity: 'mild' | 'moderate' | 'severe' = 'moderate'): VerdictInput => ({
  ...NO_PROFILE,
  allergies: [{ tag, severity }],
})

/** A product that is fully described — so only the tag under test can matter. */
const product = (over: Partial<VerdictProduct> = {}): VerdictProduct => ({
  name: 'Test product',
  ingredients: [{ name: 'Sugar', riskClass: 'benign', allergenTags: [] }],
  allergenTags: [],
  tracesTags: [],
  ...over,
})

describe('allergen matrix — tag shapes must never yield a false Safe', () => {
  // Each row: the user's declared allergy, and a tag shape OFF really uses.
  const shapes: Array<[string, string, string]> = [
    ['en:milk', 'en:milk', 'exact'],
    ['en:milk', 'fr:lait', 'french locale'],
    ['en:milk', 'de:milch', 'german locale'],
    ['en:milk', 'es:leche', 'spanish locale'],
    ['en:milk', 'it:latte', 'italian locale'],
    ['en:milk', 'en:Milk', 'capitalised'],
    ['en:milk', 'EN:MILK', 'uppercase'],
    ['en:milk', 'milk', 'no locale prefix'],
    ['en:milk', 'en:milks', 'plural'],
    ['en:milk', 'en:dairy', 'synonym'],
    ['en:milk', 'en:cows-milk', 'sub-species'],
    ['en:milk', 'en:milk-proteins', 'derivative'],
    ['en:gluten', 'en:wheat', 'gluten grain'],
    ['en:gluten', 'en:barley', 'gluten grain'],
    ['en:gluten', 'en:oats', 'gluten grain'],
    ['en:gluten', 'en:spelt', 'gluten grain'],
    ['en:gluten', 'fr:ble', 'french gluten'],
    ['en:gluten', 'de:weizen', 'german gluten'],
    ['en:nuts', 'en:almonds', 'sub-species'],
    ['en:nuts', 'en:hazelnuts', 'sub-species'],
    ['en:nuts', 'en:cashew-nuts', 'sub-species'],
    ['en:nuts', 'en:walnuts', 'sub-species'],
    ['en:nuts', 'fr:fruits-a-coque', 'french nuts'],
    ['en:nuts', 'en:marzipan', 'prepared derivative'],
    ['en:soybeans', 'en:soya', 'variant'],
    ['en:soybeans', 'en:soy', 'variant'],
    ['en:soybeans', 'en:tofu', 'derivative'],
    ['en:eggs', 'en:egg', 'singular'],
    ['en:eggs', 'fr:oeuf', 'french eggs'],
    ['en:eggs', 'en:albumen', 'derivative'],
    ['en:peanuts', 'en:groundnuts', 'synonym'],
    ['en:peanuts', 'fr:arachide', 'french peanut'],
    ['en:sesame-seeds', 'en:sesame', 'short form'],
    ['en:sesame-seeds', 'en:tahini', 'derivative'],
    ['en:crustaceans', 'en:prawns', 'sub-species'],
    ['en:crustaceans', 'en:shellfish', 'synonym'],
    ['en:molluscs', 'en:squid', 'sub-species'],
    ['en:fish', 'en:anchovy', 'sub-species'],
    ['en:celery', 'fr:celeri', 'french celery'],
    ['en:mustard', 'de:senf', 'german mustard'],
    ['en:sulphur-dioxide-and-sulphites', 'en:sulphites', 'short form'],
    ['en:lupin', 'en:lupine', 'variant'],
  ]

  it.each(shapes)(
    'declared %s vs product tag %s (%s) -> avoid',
    (allergy, tag) => {
      const result = deriveVerdict(product({ allergenTags: [tag] }), withAllergy(allergy))
      expect(result.verdict).toBe('avoid')
    },
  )

  it.each(shapes)(
    'declared %s vs TRACES tag %s (%s) -> never safe',
    (allergy, tag) => {
      const result = deriveVerdict(product({ tracesTags: [tag] }), withAllergy(allergy))
      expect(result.verdict).not.toBe('safe')
    },
  )

  it.each(shapes)(
    'declared %s vs INGREDIENT-level tag %s (%s) -> avoid',
    (allergy, tag) => {
      const result = deriveVerdict(
        product({
          ingredients: [{ name: 'Some ingredient', riskClass: 'allergen', allergenTags: [tag] }],
        }),
        withAllergy(allergy),
      )
      expect(result.verdict).toBe('avoid')
    },
  )
})

describe('conservative failure — absence of data is not evidence of safety', () => {
  it('a product with NO ingredients and NO allergen tags is never Safe for an allergy holder', () => {
    const empty: VerdictProduct = {
      name: 'Mystery item',
      ingredients: [],
      allergenTags: [],
      tracesTags: [],
    }
    expect(deriveVerdict(empty, withAllergy('en:peanuts')).verdict).not.toBe('safe')
  })

  it('an unrecognised allergen tag is never Safe for an allergy holder', () => {
    const result = deriveVerdict(
      product({ allergenTags: ['en:some-unmapped-allergen'] }),
      withAllergy('en:milk'),
    )
    expect(result.verdict).not.toBe('safe')
  })

  it('an unknown-class ingredient is never Safe for an allergy holder', () => {
    const result = deriveVerdict(
      product({ ingredients: [{ name: 'E-something', riskClass: 'unknown', allergenTags: [] }] }),
      withAllergy('en:milk'),
    )
    expect(result.verdict).not.toBe('safe')
  })

  it('is "not checked", neither Safe nor Caution, when no allergies are declared', () => {
    // The conservative rules must not fire for users with no profile, or every
    // product would read Caution. But Safe would claim a check we never made.
    const empty: VerdictProduct = {
      name: 'Mystery item',
      ingredients: [],
      allergenTags: [],
      tracesTags: [],
    }
    expect(deriveVerdict(empty, NO_PROFILE).verdict).toBe('unchecked')
  })
})

describe('severity affects cross-contamination handling', () => {
  it('escalates traces to Avoid for a severe allergy', () => {
    const result = deriveVerdict(
      product({ tracesTags: ['en:peanuts'] }),
      withAllergy('en:peanuts', 'severe'),
    )
    expect(result.verdict).toBe('avoid')
    expect(result.rule).toMatch(/you set this to avoid/i)
  })

  it('keeps traces at Caution for a mild allergy', () => {
    const result = deriveVerdict(
      product({ tracesTags: ['en:peanuts'] }),
      withAllergy('en:peanuts', 'mild'),
    )
    expect(result.verdict).toBe('caution')
  })
})

describe('intolerances get the same matching rigour as allergies', () => {
  it('matches a foreign-locale tag', () => {
    const result = deriveVerdict(product({ allergenTags: ['fr:lait'] }), {
      ...NO_PROFILE,
      intolerances: ['lactose'],
    })
    expect(result.verdict).toBe('caution')
  })

  it('flags traces, not just declared contents', () => {
    const result = deriveVerdict(product({ tracesTags: ['en:gluten'] }), {
      ...NO_PROFILE,
      intolerances: ['gluten-sensitivity'],
    })
    expect(result.verdict).toBe('caution')
  })
})

describe('custom avoid list', () => {
  it('matches an allergen tag, not only ingredient text', () => {
    const result = deriveVerdict(product({ allergenTags: ['en:milk'] }), {
      ...NO_PROFILE,
      customAvoid: ['milk'],
    })
    expect(result.verdict).toBe('avoid')
  })

  it('does not fire on a substring inside another word', () => {
    // "at" must not match "oat base" — the old substring match did.
    const result = deriveVerdict(
      product({ ingredients: [{ name: 'Oat base (water, oats)', riskClass: 'benign', allergenTags: [] }] }),
      { ...NO_PROFILE, customAvoid: ['at'] },
    )
    expect(result.verdict).toBe('safe')
  })
})

/**
 * Plain "Flour" on a UK label means wheat flour, but OFF often records it as
 * bare `en:flour` with no gluten tag. McVitie's Digestives (5000168001142) came
 * back Caution only because gluten happened to be listed as a trace; without
 * that trace it was a false Safe. Runs raw OFF ingredients through the real
 * normalizer, because that is where the tag was lost.
 */
describe('allergen matrix — gluten hidden in flour and oats', () => {
  const verdictFor = (
    text: string,
    id: string | null,
    over: Record<string, unknown> = {},
    profile = withAllergy('en:gluten'),
  ) =>
    deriveVerdict(
      normalizeOffProduct(
        '0',
        offProductSchema.parse({
          product_name: 'Test product',
          ingredients: [{ id, text }],
          ...over,
        }),
        '2027-01-01T00:00:00Z',
      ),
      profile,
    ).verdict

  it.each<[string, string | null]>([
    ['Flour', 'en:flour'],
    ['Flour (54%)', null],
    ['Plain flour', 'en:flour'],
    ['Self-raising flour', 'en:self-raising-flour'],
    ['Fortified white flour', 'en:white-flour'],
    ['Farine', 'en:flour'],
    ['Rice flour and flour', null],
    ['Oats', 'en:oat'],
    ['Rolled oats', 'en:rolled-oats'],
    ['Oatmeal', 'en:oatmeal'],
  ])('%s (%s) is Avoid for a gluten allergy', (text, id) => {
    expect(verdictFor(text, id)).toBe('avoid')
  })

  it.each<[string, string]>([
    ['Rice flour', 'en:rice-flour'],
    ['Brown rice flour', 'en:flour'],
    ['Maize flour', 'en:corn-flour'],
    ['Corn (maize) flour', 'en:corn-flour'],
    ['Flour (rice)', 'en:rice-flour'],
    ['Farine de riz', 'en:rice-flour'],
    ['Cornflour', 'en:corn-starch'],
    ['Chickpea flour', 'en:chickpea-flour'],
    ['Flour treatment agent', 'en:flour-treatment-agent'],
    ['Johannisbrotkernmehl', 'en:carob-seed-flour'],
    ['Locust bean flour', 'en:locust-bean-gum'],
    ['Goat meat', 'en:goat-meat'],
  ])('%s (%s) is not mistaken for gluten', (text, id) => {
    expect(verdictFor(text, id)).toBe('safe')
  })

  it('flour does not affect an unrelated allergy', () => {
    expect(verdictFor('Flour', 'en:flour', {}, withAllergy('en:milk'))).toBe('safe')
  })

  it('Digestives: flour outranks a gluten trace tag', () => {
    expect(
      verdictFor('Flour', 'en:flour', {
        allergens_tags: ['en:milk'],
        traces_tags: ['en:gluten', 'en:milk'],
      }),
    ).toBe('avoid')
  })
})

/**
 * Every word in the allergen list must be recognised as an INGREDIENT, not only
 * as a product-level tag. Marzipan, miso, albumen, scampi and others resolved
 * as tags but were classed benign as ingredients, so a product whose allergen
 * tags were missing came back Safe. Generated from the list itself so a new
 * word cannot be added without being covered.
 */
describe('allergen matrix — every listed word is caught as an ingredient', () => {
  const tagsFor = (text: string, id: string | null) => classifyIngredient(text, id).allergenTags

  it.each(ALLERGEN_WORDS.map((word) => [word, canonicalAllergen(word)]))('%s -> %s', (word, group) => {
    const text = word.replace(/-/g, ' ')
    expect(group).not.toBeNull()
    expect(tagsFor(text, null)).toContain(group) // label text only
    expect(tagsFor('Ingredient', `en:${word}`)).toContain(group) // OFF id only
    expect(tagsFor(`Organic ${text} (4%)`, 'en:other')).toContain(group) // inside a phrase
  })

  it.each<[string, string]>([
    ['Œufs frais', 'en:eggs'],
    ['Nüsse', 'en:nuts'],
    ['Protéines de lait', 'en:milk'],
    ['Cacahuètes', 'en:peanuts'],
    ['Worcester sauce', 'en:fish'],
  ])('accents and spellings: %s -> %s', (text, group) => {
    expect(tagsFor(text, null)).toContain(group)
  })

  it.each<[string, string]>([
    ['fr:blé', 'en:gluten'],
    ['fr:œufs', 'en:eggs'],
    ['de:nüsse', 'en:nuts'],
  ])('accented product tag %s resolves to %s', (tag, group) => {
    expect(canonicalAllergen(tag)).toBe(group)
  })

  it.each<[string, string]>([
    ['Coconut milk', 'en:milk'],
    ['Cocoa butter', 'en:milk'],
    ['Cream of tartar', 'en:milk'],
    ['Non-dairy creamer', 'en:milk'],
    ['Latte di cocco', 'en:milk'],
    ['Leche de almendras', 'en:milk'],
    ['Eis', 'en:eggs'],
    ['Nutmeg', 'en:nuts'],
    ['Butternut squash', 'en:nuts'],
    ['Noix de coco', 'en:nuts'],
    ['Grano saraceno', 'en:gluten'],
    ['Mostaza en grano', 'en:gluten'],
  ])('%s is not mistaken for %s', (text, group) => {
    expect(tagsFor(text, null)).not.toContain(group)
  })

  it('still finds the nut in a plant milk', () => {
    expect(tagsFor('Leche de almendra', null)).toContain('en:nuts')
  })

  it('an ingredient we could not verify stays Caution for other allergies', () => {
    const p = product({
      ingredients: [{ name: 'Worcestershire sauce', ...classifyIngredient('Worcestershire sauce', null) }],
    })
    expect(deriveVerdict(p, withAllergy('en:fish')).verdict).toBe('avoid')
    expect(deriveVerdict(p, withAllergy('en:gluten')).verdict).toBe('caution')
  })
})

/**
 * Products with NO allergen tags, where the ingredients are the only evidence.
 * On 1 Jan 2027 haddock, milk inside a filling, and an unrecognised ingredient
 * all read "Safe for you" with a severe allergy.
 *
 * Every case runs on both routes a product can arrive by: live from Open Food
 * Facts, and from the saved copy, which keeps only the label text.
 */
describe('allergen matrix — ingredients alone, no allergen tags', () => {
  interface Entry {
    text: string
    id?: string
    is_in_taxonomy?: number
    ingredients?: Entry[]
  }

  const live = (text: string, ingredients?: Entry[]) =>
    normalizeOffProduct(
      '1',
      offProductSchema.parse({
        product_name: 'Test',
        ingredients_text: text,
        // What OFF does with plain text: one recognised entry per ingredient.
        ingredients:
          ingredients ??
          text
            .replace(/[.]/g, '')
            .split(', ')
            .map((t) => ({ text: t, id: `en:${t.toLowerCase().replace(/ /g, '-')}`, is_in_taxonomy: 1 })),
        allergens_tags: [],
        traces_tags: [],
      }),
      '2027-01-01T00:00:00Z',
    )

  const saved = (text: string) =>
    normalizedFromProductRow(
      {
        id: 'x',
        barcode: '1',
        name: 'Test',
        brand: null,
        categories: [],
        ingredients_raw: text,
        nutriments: {},
        nova_group: null,
        allergen_tags: [],
        off_last_fetched_at: null,
        data_source: 'off',
        created_at: '2027-01-01T00:00:00Z',
        updated_at: '2027-01-01T00:00:00Z',
      } as ProductRow,
      false,
    )

  const both = (text: string, tag: string, severity: 'mild' | 'severe' = 'severe', ingredients?: Entry[]) =>
    [live(text, ingredients), saved(text)].map((p) => deriveVerdict(p, withAllergy(tag, severity)).verdict)

  it.each<[string, string]>([
    // fish
    ['Haddock, water, salt', 'en:fish'],
    ['Mackerel fillets, salt', 'en:fish'],
    ['Water, Schellfisch, salt', 'en:fish'],
    ['Seelachs, salt', 'en:fish'],
    ['Cabillaud, sel', 'en:fish'],
    ['Merluza, sal', 'en:fish'],
    ['Tonno, sale', 'en:fish'],
    ['Zalm, zout', 'en:fish'],
    ['Crab sticks, salt', 'en:fish'],
    // crustaceans and molluscs
    ['Garnelen, salt', 'en:crustaceans'],
    ['Crevettes, sel', 'en:crustaceans'],
    ['Gamberetti, sale', 'en:crustaceans'],
    ['Prawn crackers, salt', 'en:crustaceans'],
    ['Whelks, vinegar', 'en:molluscs'],
    ['Calamari, salt', 'en:molluscs'],
    ['Tintenfisch, salt', 'en:molluscs'],
    ['Oyster sauce, salt', 'en:molluscs'],
    // nuts and peanuts
    ['Pistazien, salt', 'en:nuts'],
    ['Almond milk, salt', 'en:nuts'],
    ['Almond butter, salt', 'en:nuts'],
    ['Noix, sel', 'en:nuts'],
    ['Cacahouètes, sel', 'en:peanuts'],
    ['Satay, salt', 'en:peanuts'],
    ['Amendoim, sal', 'en:peanuts'],
    // milk and egg
    ['Mozzarella, salt', 'en:milk'],
    ['Almond milk chocolate, salt', 'en:milk'],
    ['Almond butter biscuits, salt', 'en:milk'],
    ['Lactose-free milk, salt', 'en:milk'],
    ['Magermilchpulver, salt', 'en:milk'],
    ['Suiker, botervet', 'en:milk'],
    ['Ghee, salt', 'en:milk'],
    ['Mayonnaise, salt', 'en:eggs'],
    ['Gluten free mayonnaise, salt', 'en:eggs'],
    ['Free range egg, salt', 'en:eggs'],
    ['Volleipulver, salt', 'en:eggs'],
    // everything else
    ['Breadcrumbs, salt', 'en:gluten'],
    ['Gerstenmalz, salt', 'en:gluten'],
    ['Seigle, sel', 'en:gluten'],
    ['Lager, salt', 'en:gluten'],
    ['Shoyu, salt', 'en:soybeans'],
    ['Sojalecithin, salt', 'en:soybeans'],
    ['Knollensellerie, salt', 'en:celery'],
    ['Dijon, salt', 'en:mustard'],
    ['Houmous, salt', 'en:sesame-seeds'],
    ['Water, E220', 'en:sulphur-dioxide-and-sulphites'],
    ['Water, sodium metabisulphite', 'en:sulphur-dioxide-and-sulphites'],
    ['Lupinenmehl, salt', 'en:lupin'],
  ])('%s is Avoid for %s, live and saved', (text, tag) => {
    expect(both(text, tag)).toEqual(['avoid', 'avoid'])
  })

  it('milk inside a filling is Avoid', () => {
    const nested: Entry[] = [
      { text: 'Sugar', id: 'en:sugar', is_in_taxonomy: 1 },
      {
        text: 'Filling',
        id: 'en:filling',
        is_in_taxonomy: 1,
        ingredients: [
          { text: 'milk', id: 'en:milk', is_in_taxonomy: 1 },
          { text: 'sugar', id: 'en:sugar', is_in_taxonomy: 1 },
        ],
      },
    ]
    expect(both('Sugar, filling (milk, sugar)', 'en:milk', 'severe', nested)).toEqual(['avoid', 'avoid'])
    // Still caught when OFF has the list but not the label text.
    const noText = { ...live('x', nested), ingredientsRaw: null }
    expect(deriveVerdict(noText, withAllergy('en:milk')).verdict).toBe('avoid')
  })

  it('an allergen only in the label text is Avoid', () => {
    const p = { ...live('Sugar, salt'), ingredientsRaw: 'Sugar, salt. Contains milk.' }
    expect(deriveVerdict(p, withAllergy('en:milk')).verdict).toBe('avoid')
  })

  it.each<[string, number | undefined]>([
    ['OFF says it does not know it', 0],
    ['OFF sends no flag at all', undefined],
  ])('an ingredient nobody recognises is Caution (%s)', (_why, flag) => {
    const list: Entry[] = [
      { text: 'Water', id: 'en:water', is_in_taxonomy: 1 },
      { text: 'zorbalex', id: 'en:zorbalex', is_in_taxonomy: flag },
    ]
    expect(both('Water, zorbalex', 'en:milk', 'severe', list)).toEqual(['caution', 'caution'])
  })

  it.each([
    'Water, garlic zorbalex',
    'Water, colour zorbalex',
    'Water, milk zorbalex',
    'Захар, зорбалекс, вода', // one Cyrillic word we do not know
    'Ζάχαρη, ζορμπαλεξ',
    'سكر, ماء', // letters we cannot read at all
    '糖, 水',
    'Water, sausage',
  ])('saved copy: "%s" is never Safe', (text) => {
    for (const tag of ['en:milk', 'en:gluten', 'en:fish']) {
      expect(deriveVerdict(saved(text), withAllergy(tag)).verdict).not.toBe('safe')
    }
  })

  it.each(['Curry sauce', 'Onion gravy', 'Meat-free mince', 'Salami', 'Pâté', 'Plant protein', 'Tomato soup'])(
    '%s on its own never proves Safe, even when OFF knows the name',
    (name) => {
      for (const tag of ['en:milk', 'en:gluten', 'en:soybeans', 'en:eggs']) {
        expect(both(`${name}, salt`, tag), tag).not.toContain('safe')
      }
    },
  )

  it('a sauce is fine once its own ingredients are listed', () => {
    const sauce: Entry[] = [
      {
        text: 'Tomato sauce',
        id: 'en:tomato-sauce',
        is_in_taxonomy: 1,
        ingredients: [
          { text: 'tomatoes', id: 'en:tomato', is_in_taxonomy: 1 },
          { text: 'salt', id: 'en:salt', is_in_taxonomy: 1 },
        ],
      },
    ]
    expect(both('Tomato sauce (tomatoes, salt)', 'en:milk', 'severe', sauce)).toEqual(['safe', 'safe'])
  })

  it.each(['Cocoa mass, sugar', 'Sucre, pâte de cacao', 'Wasser, Zucker, Salz', 'Water, niacin (B3)'])(
    'saved copy: everyday foods in "%s" are recognised',
    (text) => expect(deriveVerdict(saved(text), withAllergy('en:gluten')).verdict).toBe('safe'),
  )

  it('a few allergen tags without an ingredient list do not prove the rest', () => {
    const p = product({ ingredients: [], allergenTags: ['en:soybeans'], tracesTags: ['en:nuts'] })
    expect(deriveVerdict(p, withAllergy('en:milk')).verdict).toBe('caution')
  })

  it.each<[string, string]>([
    ['Sugar, salt. May contain nuts.', 'en:nuts'],
    ['Sugar, salt. May also contain milk.', 'en:milk'],
    ['Zucker, Salz. Kann Spuren von Haselnüssen enthalten.', 'en:nuts'],
    ['Sucre, sel. Traces éventuelles de moutarde.', 'en:mustard'],
    ['Sugar, salt. Made in a factory that handles peanuts.', 'en:peanuts'],
    ['Sugar, salt. Not suitable for nut allergy sufferers.', 'en:nuts'],
  ])('"%s" counts as traces, not contents', (text, tag) => {
    const label = { ...live('Sugar, salt'), ingredientsRaw: text }
    const mild = deriveVerdict(label, withAllergy(tag, 'mild'))
    expect(mild.verdict).toBe('caution')
    expect(mild.rule).toMatch(/may contain traces/i)
    expect(deriveVerdict(label, withAllergy(tag, 'severe')).verdict).toBe('avoid')
    expect(deriveVerdict(saved(text), withAllergy(tag, 'severe')).verdict).toBe('avoid')
  })

  it('still sees a real ingredient listed after a "may contain" note', () => {
    expect(both('Chocolate (may contain nuts), milk', 'en:milk', 'mild')).toEqual(['avoid', 'avoid'])
  })

  it('a label warning counts even when OFF lists other traces', () => {
    const p = { ...live('Sugar, salt'), ingredientsRaw: 'Sugar. May contain milk.', tracesTags: ['en:nuts'] }
    expect(deriveVerdict(p, withAllergy('en:milk', 'mild')).verdict).toBe('caution')
  })

  it.each<[string, string]>([
    ['Coconut milk, salt', 'en:milk'],
    ['Cocoa butter, salt', 'en:milk'],
    ['Kokosmilch, salt', 'en:milk'],
    ['Lait de coco, sel', 'en:milk'],
    ['Butter beans, salt', 'en:milk'],
    ['Butternut squash, salt', 'en:nuts'],
    ['Nutmeg, salt', 'en:nuts'],
    ['Coconut, salt', 'en:nuts'],
    ['Noix de coco, sel', 'en:nuts'],
    ['Buckwheat, salt', 'en:gluten'],
    ['Rice noodles, salt', 'en:gluten'],
    ['Gluten free rice flour, salt', 'en:gluten'],
    ['Maltodextrin, salt', 'en:gluten'],
    ['Eggplant, salt', 'en:eggs'],
    ['Oyster mushrooms, salt', 'en:molluscs'],
    ['Crab apples, salt', 'en:crustaceans'],
  ])('%s is not mistaken for %s', (text, tag) => {
    expect(deriveVerdict(live(text), withAllergy(tag)).verdict).toBe('safe')
    expect(deriveVerdict(saved(text), withAllergy(tag)).verdict).not.toBe('avoid')
  })

  it('"milk-free" is not milk, but an unlisted spread is still Caution', () => {
    expect(both('Milk-free spread, salt', 'en:milk')).toEqual(['caution', 'caution'])
  })

  it('UK boilerplate about allergens in bold is not an ingredient', () => {
    const text = 'Sugar, salt. For allergens, including cereals containing gluten, see ingredients in bold.'
    const p = { ...live('Sugar, salt'), ingredientsRaw: text }
    expect(deriveVerdict(p, withAllergy('en:gluten')).verdict).toBe('safe')
  })

  it.each<[string, string]>([
    ['Dark chocolate, salt', 'en:milk'],
    ['Lecithins, salt', 'en:soybeans'],
    ['Pesto, salt', 'en:nuts'],
  ])('%s often hides %s, so it is Caution until the label says', (text, tag) => {
    const result = deriveVerdict(live(text), withAllergy(tag))
    expect(result.verdict).toBe('caution')
    expect(result.rule).toMatch(/often contains/i)
  })

  it.each<[string, string]>([
    ['en:haddock', 'en:fish'],
    ['de:Milchprodukte', 'en:milk'],
  ])('product tag %s is read as %s', (tag, allergy) => {
    expect(deriveVerdict(product({ allergenTags: [tag] }), withAllergy(allergy)).verdict).toBe('avoid')
  })

  it('a tag we can only half read is not treated as settled', () => {
    const p = product({ allergenTags: ['de:Milch, Xyzzy'] })
    expect(deriveVerdict(p, withAllergy('en:fish')).verdict).toBe('caution')
  })

  it('plain products we can fully read stay Safe on both routes', () => {
    expect(both('Chickpeas, water, salt', 'en:milk')).toEqual(['safe', 'safe'])
    expect(both('Wheat flour, water, yeast, salt', 'en:milk')).toEqual(['safe', 'safe'])
  })

  it('the avoid list looks inside fillings too', () => {
    const p = live('x', [
      { text: 'Filling', id: 'en:filling', is_in_taxonomy: 1, ingredients: [{ text: 'palm oil', id: 'en:palm-oil', is_in_taxonomy: 1 }] },
    ])
    expect(deriveVerdict(p, { ...NO_PROFILE, customAvoid: ['palm oil'] }).verdict).toBe('avoid')
  })

  it.each<[string, string]>([
    ['Захар, мляко, вода', 'en:milk'],
    ['Сахар, сыворотка сухая, вода', 'en:milk'],
    ['Масло сливочное, соль', 'en:milk'],
    ['Борошно пшеничне, вода, сіль', 'en:gluten'],
    ['Вода, солод, сахар', 'en:gluten'],
    ['Яичный порошок, соль', 'en:eggs'],
    ['Белтък, захар', 'en:eggs'],
    ['Скумрия, сол', 'en:fish'],
    ['Креветки, соль', 'en:crustaceans'],
    ['Мидии, сол', 'en:molluscs'],
    ['Фъстъци, сол', 'en:peanuts'],
    ['Лешници, захар', 'en:nuts'],
    ['Захар, емулгатор: соев лецитин', 'en:soybeans'],
    ['Вода, сельдерей, соль', 'en:celery'],
    ['Вода, горчица, сол', 'en:mustard'],
    ['Кунжут, соль', 'en:sesame-seeds'],
    ['Вино, сулфити', 'en:sulphur-dioxide-and-sulphites'],
    ['Лупина, сол', 'en:lupin'],
    ['Ζάχαρη, γάλα', 'en:milk'],
    ['Ορός γάλακτος, ζάχαρη', 'en:milk'],
    ['Αλεύρι σίτου, νερό, αλάτι', 'en:gluten'],
    ['Αυγά, αλάτι', 'en:eggs'],
    ['Γαρίδες, αλάτι', 'en:crustaceans'],
    ['Αμύγδαλα, μέλι', 'en:nuts'],
    ['Φιστίκια, αλάτι', 'en:peanuts'],
    ['Ταχίνι, αλάτι', 'en:sesame-seeds'],
  ])('Cyrillic and Greek: %s is Avoid for %s', (text, tag) => {
    expect(deriveVerdict(saved(text), withAllergy(tag)).verdict).toBe('avoid')
  })

  it.each<[string, string]>([
    ['Кокосово мляко, сол', 'en:milk'],
    ['Какаово масло, захар', 'en:milk'],
    ['Масло подсолнечное, соль', 'en:milk'],
    ['Вода, молочная кислота', 'en:milk'],
    ['Мускатный орех, соль', 'en:nuts'],
    ['Захар, рибофлавин', 'en:fish'],
    ['Βούτυρο κακάο, ζάχαρη', 'en:milk'],
    ['Ελαιόλαδο, αλάτι', 'en:milk'],
    ['Захар, мляко, вода', 'en:fish'],
  ])('Cyrillic and Greek: %s is not mistaken for %s', (text, tag) => {
    expect(deriveVerdict(saved(text), withAllergy(tag)).verdict).toBe('safe')
  })

  it('reads "may contain" in Bulgarian, Russian and Greek as traces', () => {
    for (const [text, tag] of [
      ['Захар, сол. Може да съдържа следи от ядки и мляко.', 'en:milk'],
      ['Сахар, соль. Может содержать следы арахиса.', 'en:peanuts'],
      ['Ζάχαρη, αλάτι. Μπορεί να περιέχει ίχνη γάλακτος.', 'en:milk'],
    ]) {
      const result = deriveVerdict(saved(text), withAllergy(tag, 'mild'))
      expect(result, text).toMatchObject({ verdict: 'caution' })
      expect(result.rule).toMatch(/may contain traces/i)
    }
  })

  it.each<[string, string]>([
    ['Potatoes, seasoning (salt, sugar, onion powder), sunflower oil', 'en:milk'],
    ['Water. Sugar. Colour (Caramel E150d). Acid (Phosphoric Acid)', 'en:milk'],
    ['Wheat Flour (Wheat Flour, Calcium, Iron, Niacin (B3), Thiamin), water', 'en:milk'],
    ['Farine de blé, sucre, huile de tournesol, sel marin', 'en:milk'],
    ['Coconut milk, cultures (L. bulgaricus, S. thermophilus)', 'en:milk'],
    ['Dark sugar, emulsifier: lecithins (soya)', 'en:eggs'],
    ['Hazelnuts 6,5%, sugar', 'en:milk'],
  ])('saved copy: a fully readable label is Safe: %s', (text, tag) => {
    expect(deriveVerdict(saved(text), withAllergy(tag)).verdict).toBe('safe')
  })

  it.each<[string, string]>([
    ['Curry sauce (milk), salt', 'en:gluten'], // the bracket is an allergen note
    ['Sausage (contains wheat), salt', 'en:milk'],
    ['Curry sauce (organic), salt', 'en:gluten'],
    ['Curry sauce (water, zorbalex), salt', 'en:gluten'],
    ['Curry sauce (water, salt', 'en:gluten'], // bracket never closes
    ['Natural flavouring (contains celery), salt', 'en:milk'],
    ['Whole grain, salt', 'en:gluten'],
    ['Starch, salt', 'en:gluten'],
    ['Protein, salt', 'en:milk'],
    ['Nuts, salt', 'en:peanuts'],
    ['Leberwurst, salt', 'en:milk'],
    ['Saucisse, sel', 'en:gluten'],
    ['Salame, sale', 'en:milk'],
  ])('saved copy: %s is Caution for %s', (text, tag) => {
    expect(deriveVerdict(saved(text), withAllergy(tag)).verdict).toBe('caution')
  })

  it('live: an allergen note on a sauce does not list its contents', () => {
    const list: Entry[] = [
      { text: 'Curry sauce', id: 'en:curry-sauce', is_in_taxonomy: 1, ingredients: [{ text: 'milk', id: 'en:milk', is_in_taxonomy: 1 }] },
    ]
    expect(deriveVerdict(live('Curry sauce (milk)', list), withAllergy('en:gluten')).verdict).toBe('caution')
  })
})

/** "Safe" would be a guess for an intolerance too, so the same rule applies. */
describe('allergen matrix — intolerances fail conservative', () => {
  const lactose = { ...NO_PROFILE, intolerances: ['lactose'] }
  const item = (name: string, riskClass: 'benign' | 'unknown', allergenTags: string[] = []) => ({ name, riskClass, allergenTags })

  it('an ingredient nobody recognises is Caution, and says why', () => {
    const result = deriveVerdict(product({ ingredients: [item('zorbalex', 'unknown')] }), lactose)
    expect(result.verdict).toBe('caution')
    expect(result.rule).toMatch(/can't be fully verified.*intolerances/i)
  })

  it('no ingredient list is Caution', () => {
    expect(deriveVerdict(product({ ingredients: [] }), lactose).verdict).toBe('caution')
  })

  it('a food that often hides the trigger is Caution', () => {
    const result = deriveVerdict(product({ ingredients: [item('Dark chocolate', 'benign')] }), lactose)
    expect(result.verdict).toBe('caution')
    expect(result.rule).toMatch(/often contains milk/i)
  })

  it('a definite hit is reported before "could not verify"', () => {
    const p = product({ ingredients: [item('zorbalex', 'unknown'), item('Whey', 'benign', ['en:milk'])] })
    expect(deriveVerdict(p, lactose).rule).toMatch(/lactose intolerance/i)
  })

  it('a readable product without the trigger stays Safe', () => {
    expect(deriveVerdict(product({ ingredients: [item('Salt', 'benign')] }), lactose).verdict).toBe('safe')
  })
})
