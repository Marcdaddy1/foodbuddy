import { useEffect } from 'react'

const APP_NAME = 'FoodBuddy'
let lastPath: string | null = null

/**
 * Tells people a new screen has opened: sets the page title and moves focus to
 * its heading. Call it once per screen, and in each state of a screen that
 * swaps its heading (loading, then loaded).
 *
 * PRIVACY: titles can reach analytics and crash reports. Name the product if
 * you need to, never the verdict or an allergy.
 */
export function useScreen(title: string): void {
  useEffect(() => {
    document.title = title === APP_NAME ? title : `${title} · ${APP_NAME}`
  }, [title])

  useEffect(() => {
    const path = window.location.pathname
    const isNewScreen = lastPath !== null && lastPath !== path
    // The heading that had focus went away with the loading screen.
    const lostFocus = lastPath === path && document.activeElement === document.body
    lastPath = path
    if (!isNewScreen && !lostFocus) return
    const heading = document.querySelector<HTMLElement>('main h1')
    if (!heading) return
    heading.tabIndex = -1
    // The router looks after the scroll position.
    heading.focus({ preventScroll: true })
  }, [])
}
