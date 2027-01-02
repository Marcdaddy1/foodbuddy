/**
 * DIET MATRIX — the diet-pattern twin of allergen-matrix.test.ts.
 *
 * Exists because diet patterns only looked at allergen tags: a beef and
 * gelatine pie read "Safe for you" to vegans and vegetarians, a beef pie did to
 * pescatarians, and sweets with 60 g of sugar did for low sugar.
 *
 * The rule: a product that conflicts with a chosen diet, or that could not be
 * checked against it, is never Safe. Do not weaken a case to make a change
 * pass. Fix the matcher in src/lib/diet.ts.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { MOCK_PRODUCTS } from '../test/mock-catalog'
import { OFF_NUTELLA, OFF_SPARSE, OFF_WEIRD } from '../lib/off/__fixtures__/off-fixtures'
import {
  normalizedFromProductRow,
  normalizedToScoringInput,
  normalizeOffProduct,
  offProductSchema,
  type ProductRow,
} from '../lib/off/normalize'
import { scoreProduct } from '../lib/scoring'
import { DIET_PATTERN_OPTIONS, deriveVerdict, type VerdictProduct } from './dietary-profile'

const ANIMAL_DIETS = ['vegan', 'vegetarian', 'pescatarian'] as const

const verdict = (product: VerdictProduct, ...dietPatterns: string[]) =>
  deriveVerdict(product, { allergies: [], intolerances: [], customAvoid: [], dietPatterns, noAllergies: true })

/** A live Open Food Facts payload, through the real normaliser. */
const live = (over: Record<string, unknown>) =>
  normalizeOffProduct('0', offProductSchema.parse({ product_name: 'Test product', ...over }), 'now')

/** The same product read back from our cache: label text only, no OFF ids. */
const cached = (ingredients_raw: string | null, over: Partial<ProductRow> = {}) =>
  normalizedFromProductRow(
    {
      barcode: '0',
      name: 'Test product',
      brand: null,
      categories: [],
      ingredients_raw,
      nutriments: {},
      nova_group: null,
      allergen_tags: [],
      off_last_fetched_at: null,
      updated_at: 'now',
      id: '1',
      ...over,
    } as ProductRow,
    false,
  )

/** One ingredient that OFF recognised, so only its name can matter. */
const one = (name: string, id: string | null = 'en:thing') => live({ ingredients: [{ id, text: name }] })

const sweet = (sugars: unknown, categories: string[] = ['en:snacks']) =>
  live({ nutriments: { sugars_100g: sugars }, categories_tags: categories })

describe('diet matrix — the four reported false Safes', () => {
  const pie = 'Wheat flour, beef (25%), water, onion, beef gelatine, salt'

  it.each(['vegan', 'vegetarian'])('beef and gelatine pie is Caution for %s', (diet) => {
    expect(verdict(cached(pie), diet)).toMatchObject({
      verdict: 'caution',
      rule: `Contains beef — not ${diet}`,
    })
  })

  it('beef pie is Caution for pescatarian', () => {
    expect(verdict(cached('Wheat flour, beef, water, salt'), 'pescatarian')).toMatchObject({
      verdict: 'caution',
      rule: 'Contains beef — not pescatarian',
    })
  })

  it('sweets with 60 g of sugar are Caution for low sugar', () => {
    expect(verdict(sweet(60), 'low-sugar')).toMatchObject({
      verdict: 'caution',
      rule: 'Sugar is 60 g per 100 g — over the 5 g low sugar limit',
    })
  })
})

describe('diet matrix — conflicts are named, in every language we expect', () => {
  // [label text, name in the reason, diets it conflicts with]
  const ALL = ['vegan', 'vegetarian', 'pescatarian']
  const NO_FISH = ['vegan', 'vegetarian']
  const VEGAN = ['vegan']
  const rows: Array<[string, string, string[]]> = [
    ['Minced Beef (25%)', 'beef', ALL],
    ['Pork', 'pork', ALL],
    ['Smoked bacon lardons', 'bacon', ALL],
    ['Gammon', 'pork', ALL],
    ['Ham', 'ham', ALL],
    ['Lamb', 'lamb', ALL],
    ['Chicken breast', 'chicken', ALL],
    ['Chicken stock', 'chicken', ALL],
    ['Chicken fat', 'chicken', ALL],
    ['Turkey', 'turkey', ALL],
    ['Duck fat', 'duck', ALL],
    ['Goose fat', 'poultry', ALL],
    ['Venison', 'game meat', ALL],
    ['Sausage roll', 'sausage', ALL],
    ['Black pudding', 'sausage', ALL],
    ['Pepperoni', 'sausage', ALL],
    ['Lamb kidneys', 'lamb', ALL],
    ["Pig's liver", 'pork', ALL],
    ['Steak', 'meat', ALL],
    ['Gelatine', 'gelatine', ALL],
    ['Gelatin', 'gelatine', ALL],
    ['Gelling agent: E441', 'gelatine', ALL],
    ['Hydrolysed collagen', 'collagen', ALL],
    ['Lard', 'animal fat', ALL],
    ['Beef suet', 'beef', ALL],
    ['Suet', 'animal fat', ALL],
    ['Dripping', 'animal fat', ALL],
    ['Tallow', 'animal fat', ALL],
    ['Animal fats', 'animal', ALL],
    ['Colour: cochineal', 'cochineal', ALL],
    ['Colour (E120)', 'cochineal', ALL],
    ['Carmines', 'cochineal', ALL],
    ['Parmesan', 'animal rennet', ALL],
    // French
    ['Bœuf haché', 'beef', ALL],
    ['Viande de porc', 'pork', ALL],
    ['Jambon', 'ham', ALL],
    ['Blanc de poulet', 'chicken', ALL],
    ['Graisse de canard', 'duck', ALL],
    ['Gélatine bovine', 'beef', ALL],
    ['Saindoux', 'animal fat', ALL],
    ['Graisses animales', 'animal', ALL],
    ['Églefin', 'fish', NO_FISH],
    // German: compounds, so whole-word matching is not enough
    ['Rindfleisch', 'beef', ALL],
    ['Schweinefleisch', 'pork', ALL],
    ['Hähnchenbrustfilet', 'chicken', ALL],
    ['Hühnereintopf', 'chicken', ALL],
    ['Putenfleisch', 'turkey', ALL],
    ['Geflügelfleisch', 'poultry', ALL],
    ['Speisegelatine', 'gelatine', ALL],
    ['Gänseschmalz', 'poultry', ALL],
    ['Fleischextrakt', 'meat', ALL],
    ['Leberwurst', 'sausage', ALL],
    ['Seelachsfilet', 'fish', NO_FISH],
    // Spanish, Italian, Portuguese, Dutch
    ['Carne de cerdo', 'pork', ALL],
    ['Jamón', 'ham', ALL],
    ['Pollo', 'chicken', ALL],
    ['Gelatina', 'gelatine', ALL],
    ['Carne bovina', 'beef', ALL],
    ['Prosciutto cotto', 'ham', ALL],
    ['Strutto', 'animal fat', ALL],
    ['Carne de porco', 'pork', ALL],
    ['Frango', 'chicken', ALL],
    ['Rundvlees', 'beef', ALL],
    ['Varkensvlees', 'pork', ALL],
    ['Kipfilet', 'chicken', ALL],
    // Fish and seafood
    ['Haddock', 'fish', NO_FISH],
    ['Mackerel fillets', 'fish', NO_FISH],
    ['Cod', 'fish', NO_FISH],
    ['Fish gelatine', 'fish', NO_FISH],
    ['Isinglass', 'fish', NO_FISH],
    ['Worcestershire sauce', 'fish', NO_FISH],
    ['King prawns', 'crustaceans', NO_FISH],
    ['Crab meat', 'crustaceans', NO_FISH],
    ['Mussels', 'molluscs', NO_FISH],
    ['Oyster sauce', 'molluscs', NO_FISH],
    ['Crevettes', 'shellfish', NO_FISH],
    // Milk, egg, honey and the rest
    ['Skimmed milk powder', 'milk', VEGAN],
    ['Whey powder', 'milk', VEGAN],
    ['Mozzarella', 'milk', VEGAN],
    ['Magermilchpulver', 'milk', VEGAN],
    ['Beurre', 'milk', VEGAN],
    ['Queso', 'milk', VEGAN],
    ['Free range egg', 'egg', VEGAN],
    ['Duck egg', 'egg', VEGAN],
    ['Hühnerei', 'egg', VEGAN],
    ['Huevos de gallina', 'egg', VEGAN],
    ['Honey', 'honey', VEGAN],
    ['Glazing agent: beeswax', 'bee products', VEGAN],
    ['Glazing agent: E904', 'shellac', VEGAN],
  ]

  it.each(rows)('%s -> names "%s"', (text, named, conflictsWith) => {
    for (const diet of ANIMAL_DIETS) {
      const result = verdict(one(text), diet)
      if (conflictsWith.includes(diet)) {
        expect(result.verdict, diet).toBe('caution')
        expect(result.rule, diet).toMatch(/^Contains /)
        expect(result.rule.toLowerCase(), diet).toContain(named)
        expect(result.rule, diet).toContain(`not ${diet}`)
      } else {
        expect(result, diet).toMatchObject({ verdict: 'safe' })
      }
    }
  })

  it('explains a foreign word in English', () => {
    expect(verdict(one('Rindfleisch'), 'vegan').rule).toBe('Contains Rindfleisch (beef) — not vegan')
  })

  it('uses the OFF id when the label text is in a script we cannot read', () => {
    expect(verdict(one('говежди желатин', 'en:beef-gelatin'), 'vegetarian').rule).toMatch(/beef/)
  })
})

describe('diet matrix — animal words that are not animals', () => {
  // Each must be Safe for a vegan, the strictest diet.
  it.each([
    'Beef tomato',
    'Beefsteak tomatoes',
    'Coconut milk',
    'Coconut cream',
    'Creamed coconut',
    'Oat milk',
    'Soya milk',
    'Almond milk',
    'Cocoa butter',
    'Shea butter',
    'Peanut butter',
    'Butter beans',
    'Butternut squash',
    'Cream of tartar',
    'Aubergine (eggplant)',
    'Nutmeg',
    'Kidney beans',
    'Oyster mushrooms',
    'Chicken of the woods',
    "Lamb's lettuce",
    'Crab apple',
    'Horseradish',
    'Gooseberries',
    'Jackfruit meat',
    'Vegan sausage',
    'Plant-based chicken pieces',
    'Vegan cheddar cheese',
    'Soya mince',
    'Vegetable suet',
    'Vegetable stock',
    'Vegetable 20% Stock',
    'Dairy-free cheese alternative',
    'Egg replacer',
    'Egg-free mayonnaise',
    'Vegan mayonnaise',
    'Vegan gravy',
    'Hot dog buns',
    'Sultanas, product of Turkey',
    'Speckled lentils',
    'Pregelatinised starch',
    'Lactic acid',
    'Lait de coco',
    'Beurre de cacao',
    "Lait d'amande",
    'Saucisse végétale',
    'Tomate cœur de bœuf',
    'Pâte de cacao',
    'Fleischtomaten',
    'Fruchtfleisch',
    'Kokosmilch',
    'Kakaobutter',
    'Milchsäure',
    'Leinsamen (Flachs)',
    'Sojawurst',
    'Vegane Wurst',
    'Leche de almendras',
    'Manteca de cacao',
    'Carne de membrillo',
    'Latte di cocco',
    'Burro di cacao',
    'Funghi porcini',
    'Vruchtvlees',
    'Cacaoboter',
    'Melkzuur',
  ])('%s is Safe for a vegan', (text) => {
    expect(verdict(one(text), 'vegan')).toMatchObject({ verdict: 'safe' })
    // The same words appear in the full label text, which is checked as well.
    expect(verdict({ ...one('Salt'), ingredientsRaw: text }, 'vegan')).toMatchObject({ verdict: 'safe' })
  })

  it.each(['Vegetarian sausage', 'Vegetarian gravy', 'Meat-free mince', 'Quorn sausages', 'Vegetarian hard cheese', 'Vegetarian parmesan'])(
    '%s is Safe for a vegetarian',
    (text) => expect(verdict(one(text), 'vegetarian')).toMatchObject({ verdict: 'safe' }),
  )

  // The nearest REAL animal product to each lookalike must still be caught.
  it.each([
    ['Beef and tomato sauce', 'vegan'],
    ['Milk chocolate with coconut', 'vegan'],
    ['Hazelnut milk chocolate', 'vegan'],
    ['Coconut milk (contains milk protein)', 'vegan'],
    ['Mango yogurt', 'vegan'],
    ['Vegetarian cheddar', 'vegan'],
    ['Vegetarian hard cheese', 'vegan'],
    ['Meat-free cheese slices', 'vegan'],
    ['Haselnussmilchschokolade', 'vegan'],
    ['Vegetable and beef stock', 'vegetarian'],
    ['Vegan casing (beef)', 'vegetarian'],
    ['Soya and chicken sausage', 'vegetarian'],
    ['Mayonnaise', 'vegan'],
    ['Meat-free mayonnaise', 'vegan'],
    ['Kidney', 'vegetarian'],
    ['Gelatine from turkey', 'vegetarian'],
    ['Chicken, free range', 'vegetarian'],
    ['Lamb with lettuce', 'vegetarian'],
  ])('%s is still Caution for %s', (text, diet) => {
    expect(verdict(one(text), diet).verdict).toBe('caution')
  })

  it('"may contain" is a factory warning, not an ingredient', () => {
    for (const text of [
      'Oats, salt. May contain milk, egg and fish.',
      'Oats, salt (may contain milk)',
      'Avoine, sel. Peut contenir : lait, œufs.',
      'Avoine, sel. Fabriqué dans un atelier utilisant du lait.',
      'Hafer, Salz. Kann Spuren von Milch und Ei enthalten.',
    ]) {
      const p = { ...one('Salt'), ingredientsRaw: text }
      expect(verdict(p, 'vegan'), text).toMatchObject({ verdict: 'safe' })
    }
  })

  it('but ingredients listed after a "may contain" sentence still count', () => {
    expect(verdict(cached('Flour, salt. May contain nuts. Filling: beef, onion.'), 'vegetarian').rule).toBe(
      'Contains beef — not vegetarian',
    )
  })
})

describe('diet matrix — data that could not be checked is never Safe', () => {
  it.each(ANIMAL_DIETS)('no ingredient list: Caution with a reason for %s', (diet) => {
    for (const p of [live({}), cached(null), cached(' . '), live({ ingredients: [] })]) {
      expect(verdict(p, diet)).toMatchObject({
        verdict: 'caution',
        rule: `No ingredient list for this product — we can't check if it's ${diet}`,
      })
    }
  })

  it('a declared fish allergen still gives the specific reason without a list', () => {
    expect(verdict(live({ allergens_tags: ['en:fish'] }), 'vegetarian').rule).toBe(
      'Contains fish — not vegetarian',
    )
  })

  it.each(['en:beef', 'en:gelatin'])('reads %s when OFF files it under allergens', (tag) => {
    const p = live({ ingredients: [{ id: 'en:salt', text: 'Salt' }], allergens_tags: [tag] })
    expect(verdict(p, 'pescatarian').rule).toMatch(/^Contains /)
  })

  it.each([
    'Natural flavouring',
    'Beef flavour',
    'Roast chicken flavour seasoning',
    'Arôme poulet',
    'Mono- and diglycerides of fatty acids',
    'Emulsifier: E471',
    'Flavour enhancer: E 635',
    'Glycerine',
    'Rennet',
    'Stock',
    'Gravy',
  ])('%s may be from an animal: Caution, without claiming it is', (text) => {
    const result = verdict(one(text), 'vegetarian')
    expect(result.verdict).toBe('caution')
    expect(result.rule).not.toMatch(/^Contains/)
    expect(result.rule).toContain(text.slice(0, 12))
  })

  it.each(['Vegetable glycerine', 'E471 of vegetable origin', 'Microbial rennet', 'Présure microbienne'])(
    '%s says it is not from an animal',
    (text) => expect(verdict(one(text), 'vegetarian').verdict).toBe('safe'),
  )

  it('an ingredient nobody recognised is Caution', () => {
    // OFF gives unrecognised text an id too; only is_in_taxonomy tells.
    const p = live({ ingredients: [{ id: 'fi:jauhettu-xyzzy', text: 'Jauhettu xyzzy', is_in_taxonomy: 0 }] })
    expect(verdict(p, 'vegetarian')).toMatchObject({
      verdict: 'caution',
      rule: 'We can\'t tell what "Jauhettu xyzzy" is made from — check it\'s vegetarian',
    })
  })

  it('a diet this version does not know is Caution, not ignored', () => {
    expect(verdict(one('Salt'), 'halal').verdict).toBe('caution')
  })

  it('no diet chosen: missing data is no diet problem, and nothing was checked', () => {
    expect(verdict(live({}))).toMatchObject({ verdict: 'unchecked', reasons: [] })
  })
})

describe('diet matrix — nothing is lost between the label and the check', () => {
  it('finds beef nested inside a filling', () => {
    const p = live({
      ingredients: [
        { id: 'en:pastry', text: 'Pastry' },
        {
          id: 'en:filling',
          text: 'Filling',
          ingredients: [{ id: 'en:sauce', text: 'Sauce', ingredients: [{ id: 'en:beef', text: 'Naudanliha' }] }],
        },
      ],
    })
    expect(verdict(p, 'pescatarian').rule).toMatch(/beef/)
  })

  it('a named mixture is fine when its contents are listed and fine', () => {
    const p = live({
      ingredients: [
        { id: 'fr:mix-maison', text: 'Mix maison', is_in_taxonomy: 0, ingredients: [{ id: 'en:salt', text: 'sel' }] },
      ],
    })
    expect(verdict(p, 'vegan').verdict).toBe('safe')
  })

  it('finds meat that only appears in the full label text', () => {
    const p = live({ ingredients: [{ id: 'en:salt', text: 'Salt' }], ingredients_text: 'Salt, pork (20%)' })
    expect(verdict(p, 'vegetarian').rule).toBe('Contains pork — not vegetarian')
  })

  it('finds cochineal that only appears as an additive number', () => {
    const p = live({ ingredients: [{ id: 'en:colour', text: 'Colour' }], additives_tags: ['en:e120'] })
    expect(verdict(p, 'vegetarian').rule).toMatch(/cochineal/)
  })

  it('believes a "not suitable for vegans" statement', () => {
    const p = { ...one('Salt'), ingredientsRaw: 'Salt. Not suitable for vegans.' }
    expect(verdict(p, 'vegan').verdict).toBe('caution')
    expect(verdict(p, 'vegetarian').verdict).toBe('safe')
  })

  it('a UK label with only plants is Safe both live and from the cache', () => {
    const text =
      'Wheat flour, water, chopped tomatoes (20%), red kidney beans, onions, rapeseed oil, garlic puree, sugar, sea salt, ground cumin, coriander leaf, citric acid'
    for (const diet of ANIMAL_DIETS) expect(verdict(cached(text), diet)).toMatchObject({ verdict: 'safe' })
  })
})

describe('diet matrix — low sugar', () => {
  const SOLID = ['en:snacks']
  const DRINK = ['en:beverages']

  // The legal "low sugars" limits: 5 g per 100 g solid, 2.5 g per 100 ml liquid.
  it.each([
    [0, SOLID, 'safe'],
    [4.99, SOLID, 'safe'],
    [5, SOLID, 'safe'],
    [5.01, SOLID, 'caution'],
    [6, SOLID, 'caution'],
    [22.5, SOLID, 'caution'], // "not high" for the health score, but not low either
    [0, DRINK, 'safe'],
    [2.49, DRINK, 'safe'],
    [2.5, DRINK, 'safe'],
    [2.51, DRINK, 'caution'],
    [5, DRINK, 'caution'],
    [8, DRINK, 'caution'],
  ])('%s g in %s -> %s', (sugars, categories, expected) => {
    expect(verdict(sweet(sugars, categories), 'low-sugar').verdict).toBe(expected)
  })

  it.each([
    [6, SOLID, 'Sugar is 6 g per 100 g — over the 5 g low sugar limit'],
    [5.01, SOLID, 'Sugar is 5.01 g per 100 g — over the 5 g low sugar limit'],
    [5.0312345, SOLID, 'Sugar is 5.03 g per 100 g — over the 5 g low sugar limit'],
    [5.0001, SOLID, 'Sugar is just over 5 g per 100 g — over the 5 g low sugar limit'],
    [10.6, ['en:sodas'], 'Sugar is 10.6 g per 100 ml — over the 2.5 g low sugar limit for drinks'],
    [2.51, DRINK, 'Sugar is 2.51 g per 100 ml — over the 2.5 g low sugar limit for drinks'],
  ])('%s g in %s says the figure and the limit', (sugars, categories, rule) => {
    expect(verdict(sweet(sugars, categories), 'low-sugar').rule).toBe(rule)
  })

  it.each([undefined, null, 'not-a-number', -3, 560])('sugar figure %s is Caution', (sugars) => {
    const result = verdict(sweet(sugars), 'low-sugar')
    expect(result.verdict).toBe('caution')
    expect(result.rule).toMatch(/sugar figure/)
  })

  it.each([
    ['no categories', []],
    ['only umbrella categories', ['en:plant-based-foods-and-beverages', 'en:plant-based-foods']],
    ['only unrecognised categories', ['en:Diepvries', 'xx:something']],
    ['a drink word the score does not know', ['fr:boissons-au-the']],
    ['accents', ['de:erfrischungsgetränke']],
    ['a drink word next to a food category', ['en:snacks', 'en:protein-shakes']],
    ['soup, which the law may count as a liquid', ['en:meals', 'en:soups', 'en:tomato-soups']],
  ])('may be a liquid (%s): 5 g limit never gives Safe', (_why, categories) => {
    const at = (sugars: number) => verdict(sweet(sugars, categories), 'low-sugar')
    expect(at(2.49).verdict).toBe('safe')
    expect(at(2.5).verdict).toBe('safe')
    for (const sugars of [2.51, 4, 5]) {
      expect(at(sugars)).toMatchObject({
        verdict: 'caution',
        rule: `Sugar is ${sugars} g per 100 g — over the 2.5 g low sugar limit if this counts as a drink or other liquid`,
      })
    }
    expect(at(5.01).rule).toBe('Sugar is 5.01 g per 100 g — over the 5 g low sugar limit')
  })

  it('a product row from the cache with no categories is held to the drink limit too', () => {
    const row = (sugars_100g: number) => cached('Water', { nutriments: { sugars_100g } as ProductRow['nutriments'] })
    expect(verdict(row(4), 'low-sugar').verdict).toBe('caution')
    expect(verdict(row(2.5), 'low-sugar').verdict).toBe('safe')
  })

  it('bread tagged "plant-based foods and beverages" is still a solid', () => {
    const bread = ['en:plant-based-foods-and-beverages', 'en:plant-based-foods', 'en:breads']
    expect(verdict(sweet(4.2, bread), 'low-sugar').verdict).toBe('safe')
  })

  it('an animal-free product is not low sugar by accident, and the reverse', () => {
    const p = live({ ingredients: [{ id: 'en:sugar', text: 'Sugar' }], nutriments: { sugars_100g: 100 } })
    expect(verdict(p, 'vegan').verdict).toBe('safe')
    expect(verdict(p, 'vegan', 'low-sugar').rule).toMatch(/^Sugar is .* low sugar limit$/)
  })
})

describe('diet matrix — how reasons combine', () => {
  it('a definite conflict is shown before "could not check"', () => {
    const p = live({ nutriments: { sugars_100g: 60 }, categories_tags: ['en:snacks'] })
    expect(verdict(p, 'vegan', 'low-sugar').rule).toMatch(/^Sugar is .* low sugar limit$/)
  })

  it('never outranks an allergy', () => {
    const result = deriveVerdict(live({ allergens_tags: ['en:milk'] }), {
      allergies: [{ tag: 'en:milk', severity: 'severe' }],
      intolerances: [],
      dietPatterns: ['vegan'],
      customAvoid: [],
    })
    expect(result).toMatchObject({ verdict: 'avoid', rule: 'Contains milk — your allergy' })
    expect(result.reasons).toHaveLength(1)
  })
})

describe('diet matrix — real entries already in the repo', () => {
  const fixture = (f: { product: unknown }) => live(f.product as Record<string, unknown>)

  it('Nutella', () => {
    const p = fixture(OFF_NUTELLA)
    expect(verdict(p, 'vegan').rule).toMatch(/milk.*not vegan/i)
    expect(verdict(p, 'vegetarian').verdict).toBe('safe')
    expect(verdict(p, 'pescatarian').verdict).toBe('safe')
    expect(verdict(p, 'low-sugar').rule).toBe('Sugar is 56.3 g per 100 g — over the 5 g low sugar limit')
  })

  it.each(DIET_PATTERN_OPTIONS.map((o) => o.id))('the two patchy entries are Caution for %s', (diet) => {
    expect(verdict(fixture(OFF_SPARSE), diet).verdict).toBe('caution')
    expect(verdict(fixture(OFF_WEIRD), diet).verdict).toBe('caution')
  })

  it('the sample catalogue', () => {
    const table = Object.fromEntries(
      MOCK_PRODUCTS.map((p) => [p.name, DIET_PATTERN_OPTIONS.map((o) => verdict(p, o.id).verdict).join(' ')]),
    )
    expect(table).toEqual({
      // vegan vegetarian pescatarian low-sugar
      Nutella: 'caution safe safe caution',
      'Coca-Cola': 'caution caution caution caution', // undisclosed flavourings
      'Tomato Ketchup': 'safe safe safe caution',
      'Spaghetti n.5': 'safe safe safe safe',
      'Oreo Original': 'safe safe safe caution', // "may contain milk" only
    })
  })

  it('50 popular products: never Safe over the limit or when the score says high, and no list is never Safe', () => {
    const { products } = JSON.parse(
      readFileSync('src/lib/scoring/__fixtures__/off-popular-products.json', 'utf-8'),
    ) as { products: Record<string, unknown>[] }
    expect(products).toHaveLength(50)
    for (const raw of products) {
      const p = live(raw)
      const high = scoreProduct(normalizedToScoringInput(p)).flags.some((f) => f.tag === 'high-sugar')
      const result = verdict(p, 'low-sugar')
      const { sugars } = p.nutriments
      if (high || sugars === null || sugars > 5) expect(result.verdict, p.name).toBe('caution')
      else if (sugars <= 2.5) expect(result.verdict, p.name).toBe('safe')
      if (p.ingredients.length === 0) {
        for (const diet of ANIMAL_DIETS) expect(verdict(p, diet).verdict, p.name).toBe('caution')
      }
    }
  })
})

/** Letters the diet check cannot read used to be dropped, which read as "fine". */
describe('diet matrix — labels in other alphabets', () => {
  const vegan = (text: string) => verdict(cached(text), 'vegan').verdict

  it.each(['Захар, мляко, вода', 'Свинско месо, сол', 'Говядина, соль', 'Ζάχαρη, γάλα', 'Κοτόπουλο, αλάτι', 'Захар, зорбалекс', '糖, 水'])(
    '%s is never Safe for a vegan',
    (text) => expect(vegan(text)).toBe('caution'),
  )

  it.each(['Захар, вода, сол', 'Кокосово мляко, вода', 'Ελαιόλαδο, αλάτι'])('%s is Safe for a vegan', (text) =>
    expect(vegan(text)).toBe('safe'),
  )
})
