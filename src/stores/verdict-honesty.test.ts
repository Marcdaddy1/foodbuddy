/**
 * "Safe" must mean we checked. Each block here was a real false Safe, or a
 * warning that left something out. Part of the allergen release gate.
 */
import { describe, expect, it } from 'vitest'
import { normalizedFromProductRow, normalizeOffProduct, offProductSchema, type ProductRow } from '../lib/off/normalize'
import {
  deriveVerdict,
  useDietaryProfileStore,
  verdictWhenInDoubt,
  type AllergyEntry,
  type VerdictInput,
} from './dietary-profile'

const profile = (over: Partial<VerdictInput> = {}): VerdictInput => ({
  allergies: [],
  intolerances: [],
  dietPatterns: [],
  customAvoid: [],
  ...over,
})
const avoiding = (...customAvoid: string[]) => profile({ customAvoid })
const allergic = (...allergies: AllergyEntry[]) => profile({ allergies })

const saved = (ingredients_raw: string | null, over: Partial<ProductRow> = {}) =>
  normalizedFromProductRow(
    {
      id: 'x',
      barcode: '0',
      name: 'Test product',
      brand: null,
      categories: [],
      ingredients_raw,
      nutriments: {},
      nova_group: null,
      allergen_tags: [],
      off_last_fetched_at: null,
      data_source: 'openfoodfacts',
      created_at: '2026-01-01',
      updated_at: '2026-01-01',
      ...over,
    } as ProductRow,
    false,
  )
const live = (ingredients: { text: string; id: string }[]) =>
  normalizeOffProduct(
    '0',
    offProductSchema.parse({
      product_name: 'Test product',
      ingredients_text: ingredients.map((i) => i.text).join(', '),
      ingredients: ingredients.map((i) => ({ is_in_taxonomy: 1, ...i })),
    }),
    '2027-01-01T00:00:00Z',
  )

describe('no allergies set', () => {
  const spread = saved('Sugar, palm oil, hazelnuts, skimmed milk powder', { allergen_tags: ['en:milk', 'en:nuts'] })

  it.each([
    ['a full product', spread],
    ['no ingredient list', saved(null)],
  ])('%s is never Safe', (_, product) => {
    expect(deriveVerdict(product, profile()).verdict).toBe('unchecked')
  })

  it('a diet alone does not earn Safe either', () => {
    const result = deriveVerdict(saved('Peanuts, salt'), profile({ dietPatterns: ['vegan'] }))
    expect(result.verdict).toBe('unchecked')
    expect(result.rule).toMatch(/fits your vegan diet, but no allergies are set/)
  })

  it('a diet conflict is still reported', () => {
    expect(deriveVerdict(spread, profile({ dietPatterns: ['vegan'] })).verdict).toBe('caution')
  })

  it('"I have none" is not a check, but lets a diet say Safe', () => {
    expect(deriveVerdict(spread, profile({ noAllergies: true })).verdict).toBe('unchecked')
    const diet = profile({ noAllergies: true, dietPatterns: ['vegan'] })
    expect(deriveVerdict(saved('Peanuts, salt'), diet).verdict).toBe('safe')
  })
})

describe('the avoid list fails as carefully as an allergy', () => {
  it.each<[string, ReturnType<typeof saved>]>([
    ['no ingredient list', saved(null)],
    ['an ingredient we do not recognise', saved('Water, zorbalex')],
    ['a flavouring that could be anything', saved('Water, natural flavouring')],
    ['an allergen tag we do not recognise', saved('Water, salt', { allergen_tags: ['en:mystery'] })],
  ])('%s is Caution', (_, product) => {
    expect(deriveVerdict(product, avoiding('kiwi')).verdict).toBe('caution')
  })

  it('stays Safe for a label it can read', () => {
    expect(deriveVerdict(saved('Chickpeas, water, sea salt, sunflower oil'), avoiding('kiwi')).verdict).toBe('safe')
  })

  it('reports "may contain" as Caution', () => {
    const result = deriveVerdict(saved('Water, sugar. May contain kiwi.'), avoiding('kiwi'))
    expect(result).toMatchObject({ verdict: 'caution', rule: 'May contain traces of kiwi — on your avoid list' })
  })

  it('says so when it cannot read the avoid word itself', () => {
    expect(deriveVerdict(saved('Water, salt'), avoiding('猕猴桃')).verdict).toBe('caution')
  })

  it('finds accented words and additive codes', () => {
    expect(deriveVerdict(saved('Water, pâté'), avoiding('pâté')).verdict).toBe('avoid')
    expect(deriveVerdict(saved('Water, emulsifier (E 471)'), avoiding('E471')).verdict).toBe('avoid')
  })

  it.each(['No added sugar. Water, salt', 'Water, salt, sugar-free'])('"%s" is not sugar', (text) => {
    expect(deriveVerdict(saved(text), avoiding('sugar')).verdict).not.toBe('avoid')
  })

  it('"no added sugar" does not hide real sugar', () => {
    expect(deriveVerdict(saved('No added sugar. Water, sugar'), avoiding('sugar')).verdict).toBe('avoid')
  })
})

describe('the avoid list reads other languages', () => {
  it('uses the product database id when there is one', () => {
    const cola = live([
      { text: 'agua', id: 'en:water' },
      { text: 'azúcar', id: 'en:sugar' },
    ])
    expect(deriveVerdict(cola, avoiding('sugar')).verdict).toBe('avoid')
    expect(deriveVerdict(cola, avoiding('kiwi')).verdict).toBe('safe')
  })

  it.each(['Agua, azúcar', 'Eau, sucre', 'Wasser, Zucker', 'Acqua, zucchero, sale', 'Water, suiker'])(
    'a saved label in another language is Caution: %s',
    (text) => {
      const result = deriveVerdict(saved(text), avoiding('sugar'))
      expect(result.verdict).toBe('caution')
      expect(result.rule).toMatch(/couldn't compare/)
    },
  )
})

describe('the avoid list finds singular and plural', () => {
  it.each([
    ['tomato', 'Tomatoes, salt'],
    ['tomatoes', 'Tomato, salt'],
    ['cherry', 'Cherries, sugar'],
    ['strawberries', 'Strawberry, sugar'],
    ['olive', 'Olives, salt'],
    ['peaches', 'Peach, sugar'],
    ['sunflower seed', 'Sunflower seeds, salt'],
    ['bay leaf', 'Bay leaves, salt'],
  ])('%s in "%s"', (term, label) => {
    expect(deriveVerdict(saved(label), avoiding(term)).verdict).toBe('avoid')
  })

  it.each([
    ['pea', 'Pear, sugar'],
    ['oat', 'Goat cheese, salt'],
    ['corn', 'Peppercorns, salt'],
  ])('%s is not in "%s"', (term, label) =>
    expect(deriveVerdict(saved(label), avoiding(term)).verdict).not.toBe('avoid'),
  )
})

describe('every match is named', () => {
  const spread = saved('Sugar, hazelnuts, skimmed milk powder. May contain peanuts.')

  it('lists two allergies, the stricter one first', () => {
    const result = deriveVerdict(
      spread,
      allergic({ tag: 'en:milk', severity: 'mild' }, { tag: 'en:nuts', severity: 'severe' }),
    )
    expect(result.verdict).toBe('avoid')
    expect(result.reasons.map((r) => r.text)).toEqual([
      'Contains tree nuts — your allergy',
      'Contains milk — your allergy',
    ])
  })

  it('adds traces and avoid-list matches, after what is definitely in it', () => {
    const result = deriveVerdict(spread, {
      ...allergic({ tag: 'en:peanuts', severity: 'moderate' }, { tag: 'en:milk', severity: 'mild' }),
      customAvoid: ['sugar'],
    })
    expect(result.reasons.map((r) => r.text)).toEqual([
      'Contains milk — your allergy',
      'Contains sugar — on your avoid list',
      'May contain traces of peanuts — your allergy',
    ])
  })

  it('a mild match never hides that something else could not be checked', () => {
    const result = deriveVerdict(saved('Milk, natural flavouring'), {
      ...allergic({ tag: 'en:nuts', severity: 'severe' }),
      intolerances: ['lactose'],
    })
    expect(result.verdict).toBe('caution')
    expect(result.reasons.some((r) => /can't be fully verified/.test(r.text))).toBe(true)
  })

  it('does not say the same allergen twice', () => {
    const result = deriveVerdict(spread, {
      ...allergic({ tag: 'en:milk', severity: 'moderate' }),
      intolerances: ['lactose'],
      customAvoid: ['milk'],
    })
    expect(result.reasons).toHaveLength(1)
  })
})

describe('a warning says where it came from', () => {
  const milk = allergic({ tag: 'en:milk', severity: 'moderate' })
  const note = (product: ReturnType<typeof saved>) => deriveVerdict(product, milk).reasons[0].note

  it('only when the ingredients do not show it', () => {
    expect(note(saved('Water, milk'))).toBeUndefined()
    expect(note(saved('Water, salt', { allergen_tags: ['en:milk'] }))).toMatch(/can't see it in the ingredients/)
    expect(note(saved(null, { allergen_tags: ['en:milk'] }))).toMatch(/no ingredient list/)
  })
})

describe('a profile in doubt', () => {
  it('is Caution, never Safe and never "no allergies set"', () => {
    for (const verdict of ['safe', 'unchecked'] as const) {
      expect(verdictWhenInDoubt({ verdict, rule: '', reasons: [] }).verdict).toBe('caution')
    }
    expect(verdictWhenInDoubt({ verdict: 'avoid', rule: 'x', reasons: [] }).verdict).toBe('avoid')
  })
})

describe('"I have none" belongs to one person on one phone', () => {
  const store = () => useDietaryProfileStore.getState()
  const EMPTY_PROFILE = { allergies: [], intolerances: [], dietPatterns: [], customAvoid: [] }
  const owner = (ownerId: string) => ({ ownerId, dirty: false, baseUpdatedAt: null })

  it('is taken back by choosing an allergy, and cannot be set over one', () => {
    store().reset()
    store().setNoAllergies(true)
    store().toggleAllergy('en:milk')
    expect(store().noAllergies).toBe(false)
    store().setNoAllergies(true)
    expect(store().noAllergies).toBe(false)
  })

  it('does not survive a change of account or a reset', () => {
    store().reset()
    store().adopt(EMPTY_PROFILE, owner('a'))
    store().setNoAllergies(true)
    store().adopt(EMPTY_PROFILE, owner('a'))
    expect(store().noAllergies).toBe(true)
    store().adopt(EMPTY_PROFILE, owner('b'))
    expect(store().noAllergies).toBe(false)
    store().setNoAllergies(true)
    store().reset()
    expect(store().noAllergies).toBe(false)
  })
})

it('splits "kiwi, banana" into two avoid words', () => {
  useDietaryProfileStore.getState().reset()
  useDietaryProfileStore.getState().addCustomAvoid('kiwi, banana; Kiwi')
  expect(useDietaryProfileStore.getState().customAvoid).toEqual(['kiwi', 'banana'])
})
