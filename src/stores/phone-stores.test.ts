import { beforeEach, describe, expect, it, vi } from 'vitest'
import { normalizeOffProduct, offProductSchema } from '../lib/off/normalize'
import { OFF_NUTELLA } from '../lib/off/__fixtures__/off-fixtures'
import { deriveVerdict } from './dietary-profile'
import { cleanLists, LISTS_STORAGE_KEY, useListsStore } from './lists'
import { cleanScans, MAX_PHONE_SCANS, PHONE_SCANS_STORAGE_KEY, usePhoneScansStore } from './phone-scans'

const nutella = normalizeOffProduct('3017620422003', offProductSchema.parse(OFF_NUTELLA.product), '2027-01-01T10:00:00Z')
const MILK = { allergies: [{ tag: 'en:milk', severity: 'moderate' as const }], intolerances: [], dietPatterns: [], customAvoid: [] }

beforeEach(() => {
  usePhoneScansStore.getState().clearScans()
  useListsStore.getState().clearLists()
})

describe('scans kept on the phone', () => {
  const add = (barcode: string) => usePhoneScansStore.getState().addScan({ ...nutella, barcode }, 30)
  const scans = () => usePhoneScansStore.getState().scans

  it('keeps one a day per product, newest first, up to the limit', () => {
    add('1')
    add('2')
    add('1')
    expect(scans().map((s) => s.barcode)).toEqual(['1', '2'])
    for (let i = 0; i < 60; i++) add(`9${i}`)
    expect(scans()).toHaveLength(MAX_PHONE_SCANS)
  })

  it('stores no verdict, because that would give away an allergy', () => {
    add('1')
    expect(Object.keys(scans()[0]).sort()).toEqual(['barcode', 'id', 'product', 'scannedAt', 'score'])
    expect(localStorage.getItem(PHONE_SCANS_STORAGE_KEY)).not.toMatch(/"verdict"/)
  })

  it('gives the same verdict after being saved and read back', () => {
    usePhoneScansStore.getState().addScan(nutella, 30)
    const [back] = cleanScans(JSON.parse(localStorage.getItem(PHONE_SCANS_STORAGE_KEY)!).state.scans)
    expect(back.product).toEqual(nutella)
    expect(deriveVerdict(back.product!, MILK).verdict).toBe('avoid')
  })

  // A half-read product could say Safe. It must come back as "Not checked".
  it.each(['allergenTags', 'tracesTags', 'flatIngredients', 'ingredients', 'ingredientsRaw', 'nutriments', 'additiveTags', 'categories'])(
    'does not trust a saved product with a damaged %s',
    (field) => {
      const scan = { id: 'a', barcode: nutella.barcode, scannedAt: '2027-01-01T10:00:00Z', score: 1 }
      expect(cleanScans([{ ...scan, product: { ...nutella, [field]: undefined } }])[0].product).toBeNull()
      expect(cleanScans([{ ...scan, product: { ...nutella, [field]: 7 } }])[0].product).toBeNull()
    },
  )

  it('drops rubbish, and survives storage that refuses to save', () => {
    expect(cleanScans('x')).toEqual([])
    expect(cleanScans([null, 3, { id: 'a' }])).toEqual([])
    const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError')
    })
    expect(() => add('1')).not.toThrow()
    expect(scans()).toHaveLength(1)
    full.mockRestore()
  })
})

describe('shopping lists', () => {
  const store = () => useListsStore.getState()

  it('saves every change', () => {
    const id = store().addList('  Weekly   shop ')!
    store().addItem(id, 'Oat milk')
    store().addItem(id, 'Bread')
    const [milk, bread] = store().lists[0].items
    store().toggleItem(id, milk.id)
    store().removeItem(id, bread.id)
    store().renameList(id, 'Saturday')
    const saved = JSON.parse(localStorage.getItem(LISTS_STORAGE_KEY)!).state.lists
    expect(cleanLists(saved)).toEqual([{ id, name: 'Saturday', items: [{ id: milk.id, name: 'Oat milk', checked: true }] }])
    store().removeList(id)
    expect(store().lists).toEqual([])
  })

  it('ignores blank names and damaged data', () => {
    expect(store().addList('   ')).toBeNull()
    const id = store().addList('A')!
    store().renameList(id, ' ')
    store().addItem(id, ' ')
    expect(store().lists[0]).toMatchObject({ name: 'A', items: [] })
    expect(cleanLists([{ id: 'a', name: 'B', items: [null, { id: 1 }] }, 4, { name: 'no id' }])).toEqual([{ id: 'a', name: 'B', items: [] }])
  })
})
