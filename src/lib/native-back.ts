/**
 * The phone's Back button. Order: close an open pop-up, then go back one
 * screen, then Home, then leave the app. Without a listener Capacitor ignores
 * pop-ups, and does nothing at all on the first screen.
 */
import { App } from '@capacitor/app'
import { Capacitor } from '@capacitor/core'

const openPopUps: (() => void)[] = []

/** Registers a pop-up's close action. Returns a function that removes it. */
export function onBackClose(close: () => void): () => void {
  openPopUps.push(close)
  return () => {
    const at = openPopUps.lastIndexOf(close)
    if (at !== -1) openPopUps.splice(at, 1)
  }
}

export interface BackActions {
  pathname: string
  canGoBack: boolean
  goBack: () => void
  goHome: () => void
  leaveApp: () => void
}

export function handleBack({ pathname, canGoBack, goBack, goHome, leaveApp }: BackActions): void {
  const closeTop = openPopUps.at(-1)
  if (closeTop) closeTop()
  else if (pathname === '/') leaveApp()
  else if (canGoBack) goBack()
  else goHome()
}

interface BackRouter {
  state: { location: { pathname: string } }
  history: { canGoBack: () => boolean; back: () => void }
  navigate: (to: { to: '/' }) => unknown
}

export function startNativeBack(router: BackRouter): void {
  if (!Capacitor.isNativePlatform()) return
  void App.addListener('backButton', () =>
    handleBack({
      pathname: router.state.location.pathname,
      canGoBack: router.history.canGoBack(),
      goBack: () => router.history.back(),
      goHome: () => void router.navigate({ to: '/' }),
      leaveApp: () => void App.minimizeApp(),
    }),
  )
}
