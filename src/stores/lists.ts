/** Shopping lists, kept on this phone. */
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { phoneStorage } from './phone-storage'

export const LISTS_STORAGE_KEY = 'foodbuddy-lists'
export const MAX_NAME_LENGTH = 80

export interface ListItem {
  id: string
  name: string
  checked: boolean
}

export interface ShoppingList {
  id: string
  name: string
  items: ListItem[]
}

interface ListsState {
  lists: ShoppingList[]
  /** Returns the new list's id, or null when the name is blank. */
  addList: (name: string) => string | null
  renameList: (id: string, name: string) => void
  removeList: (id: string) => void
  addItem: (listId: string, name: string) => void
  toggleItem: (listId: string, itemId: string) => void
  removeItem: (listId: string, itemId: string) => void
  clearLists: () => void
}

const tidy = (name: string) => name.trim().replace(/\s+/g, ' ').slice(0, MAX_NAME_LENGTH)

/** Reads saved lists back, dropping anything damaged. */
export function cleanLists(saved: unknown): ShoppingList[] {
  if (!Array.isArray(saved)) return []
  return saved.flatMap((list) => {
    if (typeof list?.id !== 'string' || typeof list.name !== 'string') return []
    const items = (Array.isArray(list.items) ? list.items : []).flatMap((item: Partial<ListItem> | null) =>
      typeof item?.id === 'string' && typeof item.name === 'string'
        ? [{ id: item.id, name: item.name, checked: item.checked === true }]
        : [],
    )
    return [{ id: list.id, name: list.name, items }]
  })
}

export const useListsStore = create<ListsState>()(
  persist(
    (set) => {
      const editList = (id: string, change: (list: ShoppingList) => ShoppingList) =>
        set((s) => ({ lists: s.lists.map((list) => (list.id === id ? change(list) : list)) }))
      return {
        lists: [],
        addList: (name) => {
          const clean = tidy(name)
          if (!clean) return null
          const id = crypto.randomUUID()
          set((s) => ({ lists: [{ id, name: clean, items: [] }, ...s.lists] }))
          return id
        },
        renameList: (id, name) => {
          const clean = tidy(name)
          if (clean) editList(id, (list) => ({ ...list, name: clean }))
        },
        removeList: (id) => set((s) => ({ lists: s.lists.filter((list) => list.id !== id) })),
        addItem: (listId, name) => {
          const clean = tidy(name)
          if (!clean) return
          const item = { id: crypto.randomUUID(), name: clean, checked: false }
          editList(listId, (list) => ({ ...list, items: [...list.items, item] }))
        },
        toggleItem: (listId, itemId) =>
          editList(listId, (list) => ({
            ...list,
            items: list.items.map((i) => (i.id === itemId ? { ...i, checked: !i.checked } : i)),
          })),
        removeItem: (listId, itemId) =>
          editList(listId, (list) => ({ ...list, items: list.items.filter((i) => i.id !== itemId) })),
        clearLists: () => set({ lists: [] }),
      }
    },
    {
      name: LISTS_STORAGE_KEY,
      version: 1,
      storage: phoneStorage<Pick<ListsState, 'lists'>>(),
      partialize: ({ lists }) => ({ lists }),
      merge: (saved, current) => ({
        ...current,
        lists: cleanLists((saved as Partial<ListsState> | undefined)?.lists),
      }),
    },
  ),
)
