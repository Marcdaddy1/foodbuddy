/**
 * Getting back into the app after signing in with Google, confirming an email
 * or resetting a password. On the web those links open a page of the site. On
 * a phone they open the app through its own link type, set up in
 * AndroidManifest.xml and Info.plist.
 *
 * `com.aegeanpulse.foodscanner://**` must be in Supabase under
 * Authentication > URL Configuration > Redirect URLs, or the links stop at the
 * website instead.
 *
 * PRIVACY: these links carry sign-in codes. Never log one.
 */
import { App } from '@capacitor/app'
import { Browser } from '@capacitor/browser'
import { Capacitor } from '@capacitor/core'
import { create } from 'zustand'
import { supabase } from './supabase'

const APP_LINK = 'com.aegeanpulse.foodscanner://'

/** Where Supabase should send someone once they are signed in. */
export function signedInLink(): string {
  return Capacitor.isNativePlatform() ? `${APP_LINK}auth` : window.location.origin
}

/** Where a password reset email should send them. */
export function resetPasswordLink(): string {
  return Capacitor.isNativePlatform()
    ? `${APP_LINK}reset-password`
    : `${window.location.origin}/reset-password`
}

/** Why the last link failed. The sign-in screen shows it. */
export const useAuthLinkError = create<{ message: string | null }>()(() => ({ message: null }))

const LINK_FAILED =
  "That link didn't work. It may have expired, or been opened on a different phone. Try again."

export type AuthLinkResult = 'signed-in' | 'reset-password' | 'failed' | 'ignored'

/** Finishes signing in from a link. Never throws. */
export async function completeAuthLink(link: string): Promise<AuthLinkResult> {
  if (!supabase || !link.startsWith(APP_LINK)) return 'ignored'
  const rest = link.slice(APP_LINK.length)
  const isReset = rest.startsWith('reset-password')
  const params = new URLSearchParams(rest.split('?')[1]?.split('#')[0] ?? '')
  const code = params.get('code')
  // They closed Google's page themselves. That is not a fault.
  if (params.get('error') === 'access_denied' && !params.get('error_code')) return 'ignored'
  if (!code) return 'failed'
  try {
    const { error } = await supabase.auth.exchangeCodeForSession(code)
    if (error) return 'failed'
    return isReset ? 'reset-password' : 'signed-in'
  } catch {
    return 'failed'
  }
}

interface AuthRouter {
  navigate: (to: { to: '/' | '/sign-in' | '/reset-password'; replace: true }) => unknown
}

/** Listens for links that open the app. Does nothing on the web. */
export function startAuthLinks(router: AuthRouter): void {
  if (!Capacitor.isNativePlatform()) return
  void App.addListener('appUrlOpen', ({ url }) => {
    void Browser.close().catch(() => undefined)
    void completeAuthLink(url).then((result) => {
      if (result === 'ignored') return
      useAuthLinkError.setState({ message: result === 'failed' ? LINK_FAILED : null })
      const to =
        result === 'signed-in' ? '/' : result === 'reset-password' ? '/reset-password' : '/sign-in'
      void router.navigate({ to, replace: true })
    })
  })
}

/**
 * Opens Google's sign-in page. In the app that is a browser tab on top, because
 * Google refuses to run inside an app's own web view.
 *
 * @param onClosed called when that tab closes, signed in or not.
 */
export async function startGoogleSignIn(onClosed: () => void): Promise<{ error: unknown }> {
  if (!supabase) return { error: new Error('not configured') }
  const native = Capacitor.isNativePlatform()
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: signedInLink(), skipBrowserRedirect: native },
  })
  if (error || !native) return { error }
  if (!data.url) return { error: new Error('no sign-in page') }
  const listener = await Browser.addListener('browserFinished', () => {
    void listener.remove()
    onClosed()
  })
  await Browser.open({ url: data.url })
  return { error: null }
}
