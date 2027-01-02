import { useState } from 'react'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { ArrowLeft, Leaf } from 'lucide-react'
import { BackButton } from '../components/BackButton'
import { cardClass, fieldClass, primaryButton } from '../components/styles'
import { useScreen } from '../hooks/useScreen'
import { authErrorMessage } from '../lib/auth-errors'
import { resetPasswordLink, signedInLink, startGoogleSignIn, useAuthLinkError } from '../lib/auth-links'
import { supabase } from '../lib/supabase'

export const Route = createFileRoute('/sign-in')({
  component: SignInScreen,
})

type Mode = 'sign-in' | 'sign-up' | 'reset'

/** Official multicolour Google "G" (brand guidelines require it unaltered). */
function GoogleMark() {
  return (
    <svg aria-hidden="true" width="20" height="20" viewBox="0 0 48 48">
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
  )
}

const MIN_PASSWORD_LENGTH = 8

const linkButton =
  'min-h-11 text-left text-sm font-semibold text-brand-700 underline underline-offset-2'

const COPY: Record<Mode, { title: string; intro: string; submit: string; switchTo: Mode; switchLabel: string }> = {
  'sign-in': {
    title: 'Welcome back',
    intro: 'Sign in to keep your scans, and your profile if you choose, in your account.',
    submit: 'Sign in',
    switchTo: 'sign-up',
    switchLabel: 'New here? Create an account',
  },
  'sign-up': {
    title: 'Create your account',
    intro: 'Your dietary profile stays private to you.',
    submit: 'Create account',
    switchTo: 'sign-in',
    switchLabel: 'Already have an account? Sign in',
  },
  reset: {
    title: 'Reset your password',
    intro: "Enter your email and we'll send you a link to set a new one.",
    submit: 'Send the link',
    switchTo: 'sign-in',
    switchLabel: 'Back to sign in',
  },
}

function SignInScreen() {
  const navigate = useNavigate()
  const [mode, setMode] = useState<Mode>('sign-in')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const linkError = useAuthLinkError((s) => s.message)
  const copy = COPY[mode]
  useScreen(copy.title)

  if (!supabase) {
    return (
      <div className="mx-auto w-full max-w-md px-4 pt-[calc(24px+env(safe-area-inset-top))]">
        <section className="rounded-2xl border border-accent-500/40 bg-surface p-5 shadow-[0_8px_32px_rgba(23,29,20,0.08)]">
          <h1 className="text-lg font-bold text-ink">Supabase not configured</h1>
          <p className="mt-1 text-sm text-ink-muted">
            Sign-in needs <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code>.
            Add them to <code>.env.local</code> and restart the dev server.
          </p>
          <Link
            to="/"
            className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-xl bg-brand-700 px-4 text-sm font-semibold text-on-brand transition-colors active:scale-[0.98]"
          >
            <ArrowLeft aria-hidden="true" size={18} strokeWidth={2} />
            Back home
          </Link>
        </section>
      </div>
    )
  }
  const client = supabase

  function begin() {
    setError(null)
    setNotice(null)
    useAuthLinkError.setState({ message: null })
    setSubmitting(true)
  }

  function switchMode(next: Mode) {
    setMode(next)
    setError(null)
    setNotice(null)
    useAuthLinkError.setState({ message: null })
  }

  async function handleGoogleSignIn() {
    begin()
    try {
      const { error: oauthError } = await startGoogleSignIn(() => setSubmitting(false))
      if (!oauthError) return
      setError(authErrorMessage(oauthError))
    } catch {
      setError("We couldn't open Google sign-in. Try again, or use your email.")
    }
    setSubmitting(false)
  }

  /** Returns what to tell them, or null once they are signed in. */
  async function submitForm(): Promise<string | null> {
    if (mode === 'reset') {
      const { error: resetError } = await client.auth.resetPasswordForEmail(email, {
        redirectTo: resetPasswordLink(),
      })
      if (resetError) throw resetError
      // Never says whether the account exists.
      return `If there's an account for ${email}, we've sent a link. Open it on this device.`
    }
    if (mode === 'sign-in') {
      const { error: signInError } = await client.auth.signInWithPassword({ email, password })
      if (signInError) throw signInError
      return null
    }
    const { data, error: signUpError } = await client.auth.signUp({
      email,
      password,
      options: { emailRedirectTo: signedInLink() },
    })
    if (signUpError) throw signUpError
    return data.session ? null : 'Check your inbox to confirm your email, then sign in.'
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    begin()
    try {
      const message = await submitForm()
      if (message === null) await navigate({ to: '/' })
      else setNotice(message)
    } catch (err) {
      setError(authErrorMessage(err))
    } finally {
      setSubmitting(false)
    }
  }

  const shownError = error ?? linkError

  return (
    <div className="mx-auto flex w-full max-w-md flex-col px-4 pb-[calc(24px+env(safe-area-inset-bottom))] pt-[calc(12px+env(safe-area-inset-top))]">
      <header className="flex items-center gap-2">
        <BackButton />
      </header>

      <div className="mt-4 flex flex-col items-center text-center">
        <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-700 text-on-brand">
          <Leaf aria-hidden="true" size={28} strokeWidth={2} />
        </span>
        <h1 className="mt-3 text-2xl font-bold text-ink">{copy.title}</h1>
        <p className="mt-1 text-sm text-ink-muted">{copy.intro}</p>
      </div>

      <section className={`mt-6 p-5 ${cardClass}`}>
        {mode !== 'reset' && (
          <>
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleGoogleSignIn()}
              className="flex min-h-12 w-full items-center justify-center gap-3 rounded-xl border border-outline bg-surface px-5 text-base font-semibold text-ink transition-colors hover:bg-surface-muted active:scale-[0.98] disabled:opacity-60"
            >
              <GoogleMark />
              Continue with Google
            </button>

            <div className="my-4 flex items-center gap-3" aria-hidden="true">
              <span className="h-px flex-1 bg-ink/10" />
              <span className="text-sm text-ink-muted">or</span>
              <span className="h-px flex-1 bg-ink/10" />
            </div>
          </>
        )}

        <form className="flex flex-col gap-3" onSubmit={(event) => void handleSubmit(event)}>
          <label className="flex flex-col gap-1 text-sm font-medium text-ink">
            Email
            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className={fieldClass}
            />
          </label>
          {mode !== 'reset' && (
            <div className="flex flex-col gap-1">
              <label htmlFor="password" className="text-sm font-medium text-ink">
                Password
              </label>
              <input
                id="password"
                type="password"
                required
                minLength={mode === 'sign-up' ? MIN_PASSWORD_LENGTH : undefined}
                aria-describedby={mode === 'sign-up' ? 'password-rule' : undefined}
                autoComplete={mode === 'sign-in' ? 'current-password' : 'new-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className={fieldClass}
              />
              {mode === 'sign-up' && (
                <p id="password-rule" className="text-sm text-ink-muted">
                  At least {MIN_PASSWORD_LENGTH} characters.
                </p>
              )}
            </div>
          )}

          {shownError && (
            <p role="alert" className="text-sm font-medium text-danger-500">
              {shownError}
            </p>
          )}
          {notice && (
            <p role="status" className="text-sm font-medium text-verdict-safe">
              {notice}
            </p>
          )}

          <button type="submit" disabled={submitting} className={`mt-1 ${primaryButton}`}>
            {submitting ? 'Working…' : copy.submit}
          </button>
        </form>

        <div className="mt-3 flex flex-col items-start">
          {mode === 'sign-in' && (
            <button type="button" className={linkButton} onClick={() => switchMode('reset')}>
              Forgot your password?
            </button>
          )}
          <button type="button" className={linkButton} onClick={() => switchMode(copy.switchTo)}>
            {copy.switchLabel}
          </button>
        </div>
      </section>
    </div>
  )
}
