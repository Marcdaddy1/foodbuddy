import { useState } from 'react'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { BackButton } from '../components/BackButton'
import { cardClass, fieldClass, primaryButton } from '../components/styles'
import { useAuth } from '../hooks/useAuth'
import { useScreen } from '../hooks/useScreen'
import { authErrorMessage } from '../lib/auth-errors'
import { supabase } from '../lib/supabase'

export const Route = createFileRoute('/reset-password')({
  component: ResetPasswordScreen,
})

/** Where a password reset email lands. The link has already signed them in. */
function ResetPasswordScreen() {
  useScreen('Set a new password')
  const navigate = useNavigate()
  const { session, loading } = useAuth()
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase) return
    setError(null)
    setSaving(true)
    try {
      const { error: saveError } = await supabase.auth.updateUser({ password })
      if (saveError) throw saveError
      await navigate({ to: '/', replace: true })
    } catch (err) {
      setError(authErrorMessage(err))
      setSaving(false)
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-4 px-4 pb-[calc(24px+env(safe-area-inset-bottom))] pt-[calc(12px+env(safe-area-inset-top))]">
      <header className="flex items-center gap-2">
        <BackButton />
        <h1 className="text-xl font-bold text-ink">Set a new password</h1>
      </header>

      <section className={`p-5 ${cardClass}`}>
        {loading ? (
          <p role="status" className="text-sm text-ink-muted">
            Checking your link…
          </p>
        ) : session ? (
          <form className="flex flex-col gap-3" onSubmit={(event) => void save(event)}>
            <p className="text-sm text-ink-muted">
              For <span className="font-medium break-words text-ink">{session.user.email}</span>
            </p>
            <div className="flex flex-col gap-1">
              <label htmlFor="new-password" className="text-sm font-medium text-ink">
                New password
              </label>
              <input
                id="new-password"
                type="password"
                required
                minLength={8}
                aria-describedby="new-password-rule"
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className={fieldClass}
              />
              <p id="new-password-rule" className="text-sm text-ink-muted">
                At least 8 characters.
              </p>
            </div>
            {error && (
              <p role="alert" className="text-sm font-medium text-danger-500">
                {error}
              </p>
            )}
            <button type="submit" disabled={saving} className={primaryButton}>
              {saving ? 'Saving…' : 'Save new password'}
            </button>
          </form>
        ) : (
          <>
            <h2 className="text-base font-bold text-ink">That link has expired</h2>
            <p className="mt-1 text-sm text-ink-muted">
              Reset links work once, for a short time. Ask for a new one from the sign-in screen.
            </p>
            <Link to="/sign-in" className={`mt-4 inline-flex items-center ${primaryButton}`}>
              Go to sign in
            </Link>
          </>
        )}
      </section>
    </div>
  )
}
