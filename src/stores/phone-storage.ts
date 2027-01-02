import { createJSONStorage } from 'zustand/middleware'

/**
 * localStorage that never throws. Saving can fail when storage is full or
 * switched off, and that must not take a verdict or a list screen down with it.
 */
export function phoneStorage<T>() {
  return createJSONStorage<T>(() => ({
    getItem: (key) => {
      try {
        return localStorage.getItem(key)
      } catch {
        return null
      }
    },
    setItem: (key, value) => {
      try {
        localStorage.setItem(key, value)
      } catch {
        // Kept in memory until the app closes.
      }
    },
    removeItem: (key) => {
      try {
        localStorage.removeItem(key)
      } catch {
        // Nothing was stored.
      }
    },
  }))
}
