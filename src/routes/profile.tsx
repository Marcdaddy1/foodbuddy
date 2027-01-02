import { useState } from 'react'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { Plus, X, LogIn, ChevronRight, Download, Trash2 } from 'lucide-react'
import { DeleteAccountDialog } from '../components/DeleteAccountDialog'
import { ProfileSyncCard } from '../components/ProfileSyncCard'
import { exportMyData, SUPPORT_EMAIL } from '../lib/account'
import { fieldClass } from '../components/styles'
import { useScreen } from '../hooks/useScreen'
import { saveExport, type SaveResult } from '../lib/save-file'
import { otherForm } from '../lib/avoid-list'
import {
  ALLERGEN_OPTIONS,
  DIET_PATTERN_OPTIONS,
  INTOLERANCE_OPTIONS,
  allergenLabel,
  useDietaryProfileStore,
} from '../stores/dietary-profile'
import { useAuth } from '../hooks/useAuth'
import { useConsentStore } from '../stores/consent'
import { initAnalytics, disableAnalytics } from '../lib/telemetry'

export const Route = createFileRoute('/profile')({
  component: ProfileScreen,
})

/** Keep in sync with package.json — surfaced here until Capacitor App.getInfo() wires in. */
const APP_VERSION = '1.0.0'

const EXPORT_MESSAGE: Record<SaveResult, { status: 'error' | 'done'; message: string }> = {
  downloaded: { status: 'done', message: 'Downloaded as foodbuddy-my-data.json.' },
  shared: { status: 'done', message: 'Sent to the app you picked.' },
  cancelled: { status: 'done', message: 'Cancelled. Nothing was saved.' },
  failed: {
    status: 'error',
    message: `We couldn't save the file. Try again, or email ${SUPPORT_EMAIL} for a copy.`,
  },
}

function SectionCard({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl bg-surface p-4 shadow-[0_8px_32px_rgba(23,29,20,0.08)]">
      <h2 className="font-heading text-base font-bold text-ink">{title}</h2>
      {hint && <p className="mt-0.5 text-xs text-ink-muted">{hint}</p>}
      <div className="mt-3">{children}</div>
    </section>
  )
}

function TogglePill({
  label,
  active,
  onClick,
}: {
  label: string
  active: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`min-h-11 rounded-full border px-3.5 py-2 text-sm font-semibold transition-colors active:scale-[0.98] ${
        active
          ? 'border-brand-700 bg-brand-700 text-on-brand'
          : 'border-outline bg-surface text-ink hover:border-brand-700'
      }`}
    >
      {label}
    </button>
  )
}

/**
 * "May contain" is the one thing severity changes, so ask that instead.
 * Saved as severity: 'severe' means Avoid, 'moderate' and 'mild' mean Caution.
 */
function MayContainChoice({
  label,
  name,
  avoid,
  onChange,
}: {
  label: string
  name: string
  avoid: boolean
  onChange: (avoid: boolean) => void
}) {
  const options = [
    { value: false, text: 'Caution' },
    { value: true, text: 'Avoid' },
  ]
  return (
    <fieldset className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
      <legend className="float-left text-sm font-medium text-ink">May contain {label.toLowerCase()}</legend>
      <div className="flex gap-2">
        {options.map(({ value, text }) => (
          <label
            key={text}
            className="flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-outline px-3 text-sm font-semibold text-ink has-checked:border-brand-700 has-checked:bg-brand-700/10"
          >
            <input
              type="radio"
              name={name}
              checked={avoid === value}
              onChange={() => onChange(value)}
              className="size-4 accent-brand-700"
            />
            {text}
          </label>
        ))}
      </div>
    </fieldset>
  )
}

function ProfileScreen() {
  useScreen('Profile')
  const navigate = useNavigate()
  const { session, loading, isConfigured, signOut } = useAuth()
  const [showDelete, setShowDelete] = useState(false)
  const [exportState, setExportState] = useState<
    { status: 'idle' | 'working' } | { status: 'error' | 'done'; message: string }
  >({ status: 'idle' })
  const consent = useConsentStore((s) => s.analyticsConsent)
  const grantConsent = useConsentStore((s) => s.grant)
  const denyConsent = useConsentStore((s) => s.deny)

  const allergies = useDietaryProfileStore((s) => s.allergies)
  const intolerances = useDietaryProfileStore((s) => s.intolerances)
  const dietPatterns = useDietaryProfileStore((s) => s.dietPatterns)
  const customAvoid = useDietaryProfileStore((s) => s.customAvoid)
  const noAllergies = useDietaryProfileStore((s) => s.noAllergies)
  const setNoAllergies = useDietaryProfileStore((s) => s.setNoAllergies)
  const toggleAllergy = useDietaryProfileStore((s) => s.toggleAllergy)
  const setAllergySeverity = useDietaryProfileStore((s) => s.setAllergySeverity)
  const toggleIntolerance = useDietaryProfileStore((s) => s.toggleIntolerance)
  const toggleDietPattern = useDietaryProfileStore((s) => s.toggleDietPattern)
  const addCustomAvoid = useDietaryProfileStore((s) => s.addCustomAvoid)
  const removeCustomAvoid = useDietaryProfileStore((s) => s.removeCustomAvoid)

  const [avoidInput, setAvoidInput] = useState('')
  const alsoFinds = customAvoid.flatMap((term) => otherForm(term) ?? [])

  function submitAvoid(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    addCustomAvoid(avoidInput)
    setAvoidInput('')
  }

  async function handleExport() {
    setExportState({ status: 'working' })
    const result = await exportMyData()
    if (!result.ok) {
      setExportState({ status: 'error', message: result.message })
      return
    }
    setExportState(EXPORT_MESSAGE[await saveExport(result.data)])
  }

  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-4 px-4 pb-[calc(96px+env(safe-area-inset-bottom))] pt-[calc(16px+env(safe-area-inset-top))]">
      <header>
        <h1 className="text-2xl font-bold text-ink">Profile</h1>
        <p className="mt-0.5 text-sm text-ink-muted">
          Your dietary profile drives every verdict. Kept on this phone, and in your account only
          if you choose. Never sent to analytics.
        </p>
      </header>

      <ProfileSyncCard />

      <SectionCard
        title="Allergies"
        hint="Products containing these get an Avoid verdict. If you have coeliac disease, choose Wheat or gluten."
      >
        <div className="flex flex-wrap gap-2">
          {ALLERGEN_OPTIONS.map((option) => (
            <TogglePill
              key={option.tag}
              label={option.label}
              active={allergies.some((a) => a.tag === option.tag)}
              onClick={() => toggleAllergy(option.tag)}
            />
          ))}
          {/* Hidden once an allergy is picked, so one tap can never wipe the list. */}
          {allergies.length === 0 && (
            <TogglePill
              label="I have none"
              active={noAllergies}
              onClick={() => setNoAllergies(!noAllergies)}
            />
          )}
        </div>
        {allergies.length > 0 && (
          <div className="mt-4 border-t border-ink/10 pt-3">
            <h3 className="text-sm font-bold text-ink">If a label says &ldquo;may contain&rdquo;</h3>
            <p className="mt-0.5 text-xs text-ink-muted">
              Should we tell you to avoid it, or just to be careful?
            </p>
            <div className="mt-3 flex flex-col gap-3">
              {allergies.map((allergy) => (
                <MayContainChoice
                  key={allergy.tag}
                  name={`may-contain-${allergy.tag}`}
                  label={allergenLabel(allergy.tag)}
                  avoid={allergy.severity === 'severe'}
                  onChange={(avoid) => setAllergySeverity(allergy.tag, avoid ? 'severe' : 'moderate')}
                />
              ))}
            </div>
          </div>
        )}
      </SectionCard>

      <SectionCard title="Intolerances" hint="Products containing these get a Caution verdict.">
        <div className="flex flex-wrap gap-2">
          {INTOLERANCE_OPTIONS.map((option) => (
            <TogglePill
              key={option.id}
              label={option.label}
              active={intolerances.includes(option.id)}
              onClick={() => toggleIntolerance(option.id)}
            />
          ))}
        </div>
      </SectionCard>

      <SectionCard title="Diet patterns" hint="Conflicting products get a Caution verdict.">
        <div className="flex flex-wrap gap-2">
          {DIET_PATTERN_OPTIONS.map((option) => (
            <TogglePill
              key={option.id}
              label={option.label}
              active={dietPatterns.includes(option.id)}
              onClick={() => toggleDietPattern(option.id)}
            />
          ))}
        </div>
      </SectionCard>

      <SectionCard
        title="Custom avoid list"
        hint="Anything else to avoid, including allergies not listed above. Use English words. If a label is in another language and we can't compare it, we'll say Caution."
      >
        <form onSubmit={submitAvoid} className="flex gap-2">
          <label className="sr-only" htmlFor="avoid-input">
            Ingredient to avoid
          </label>
          <input
            id="avoid-input"
            type="text"
            placeholder="e.g. palm oil"
            value={avoidInput}
            onChange={(e) => setAvoidInput(e.target.value)}
            className={fieldClass}
          />
          <button
            type="submit"
            aria-label="Add to avoid list"
            className="flex min-h-12 min-w-12 items-center justify-center rounded-xl bg-brand-700 text-on-brand transition-transform active:scale-[0.98]"
          >
            <Plus aria-hidden="true" size={24} strokeWidth={2} />
          </button>
        </form>
        {customAvoid.length > 0 && (
          <ul className="mt-3 flex flex-wrap gap-2">
            {customAvoid.map((term) => (
              <li key={term}>
                <span className="inline-flex min-h-11 max-w-full items-center rounded-full border border-ink/15 bg-surface-muted pl-3.5 text-sm font-medium text-ink">
                  <span className="min-w-0 break-words">{term}</span>
                  <button
                    type="button"
                    aria-label={`Remove ${term} from avoid list`}
                    onClick={() => removeCustomAvoid(term)}
                    className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full text-ink-muted transition-colors hover:text-danger-500"
                  >
                    <X aria-hidden="true" size={16} strokeWidth={2} />
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )}
        {alsoFinds.length > 0 && (
          <p className="mt-3 text-sm text-ink-muted">Also finds: {alsoFinds.join(', ')}</p>
        )}
      </SectionCard>

      <SectionCard title="Account">
        {loading ? (
          <p className="text-sm text-ink-muted">Checking your session…</p>
        ) : session ? (
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-3">
              <p className="min-w-0 text-sm break-words text-ink">
                Signed in as <span className="font-semibold">{session.user.email}</span>
              </p>
              <button
                type="button"
                className="min-h-11 shrink-0 rounded-xl px-3 text-sm font-semibold text-brand-700 transition-colors hover:bg-brand-700/10 active:scale-[0.98]"
                onClick={() => void signOut()}
              >
                Sign out
              </button>
            </div>

            <div className="border-t border-ink/10 pt-3">
              <button
                type="button"
                disabled={exportState.status === 'working'}
                onClick={() => void handleExport()}
                className="flex min-h-11 w-full items-center gap-3 rounded-xl px-1 text-left transition-colors hover:bg-surface-muted active:scale-[0.98] disabled:opacity-60"
              >
                <Download aria-hidden="true" size={20} strokeWidth={2} className="text-brand-700" />
                <span>
                  <span className="block text-sm font-semibold text-ink">
                    {exportState.status === 'working' ? 'Preparing your data…' : 'Export my data'}
                  </span>
                  <span className="block text-xs text-ink-muted">
                    One file with everything in your account and on this phone.
                  </span>
                </span>
              </button>
              {(exportState.status === 'error' || exportState.status === 'done') && (
                <p
                  role="status"
                  className={`mt-1 px-1 text-xs font-medium ${
                    exportState.status === 'error' ? 'text-danger-500' : 'text-verdict-safe'
                  }`}
                >
                  {exportState.message}
                </p>
              )}

              <button
                type="button"
                onClick={() => setShowDelete(true)}
                className="mt-3 flex min-h-11 w-full items-center gap-3 rounded-xl px-1 text-left transition-colors hover:bg-danger-500/10 active:scale-[0.98]"
              >
                <Trash2 aria-hidden="true" size={20} strokeWidth={2} className="text-danger-500" />
                <span>
                  <span className="block text-sm font-semibold text-danger-500">
                    Delete my account
                  </span>
                  <span className="block text-xs text-ink-muted">
                    Removes your account and its data for good.
                  </span>
                </span>
              </button>
            </div>
          </div>
        ) : (
          <Link
            to="/sign-in"
            className="flex min-h-11 items-center justify-between gap-3 rounded-xl px-1 transition-colors hover:bg-surface-muted active:scale-[0.98]"
          >
            <span className="flex items-center gap-3">
              <LogIn aria-hidden="true" size={24} strokeWidth={2} className="text-brand-700" />
              <span>
                <span className="block text-sm font-semibold text-ink">
                  {isConfigured ? 'Sign in' : 'Sign in (Supabase not configured)'}
                </span>
                <span className="block text-xs text-ink-muted">
                  Keep your scans, and your profile if you choose, in your account.
                </span>
              </span>
            </span>
            <ChevronRight aria-hidden="true" size={20} strokeWidth={2} className="text-ink-muted" />
          </Link>
        )}
      </SectionCard>

      <SectionCard
        title="Analytics consent"
        hint="Anonymous usage analytics. Your dietary and allergy data is never included."
      >
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm text-ink">
            Status:{' '}
            <span className="font-semibold">
              {consent === 'granted' ? 'Allowed' : consent === 'denied' ? 'Declined' : 'Not set'}
            </span>
          </p>
          {consent === 'granted' ? (
            <button
              type="button"
              className="min-h-11 rounded-xl border border-outline px-4 text-sm font-semibold text-ink transition-colors hover:border-danger-500 hover:text-danger-500 active:scale-[0.98]"
              onClick={() => {
                denyConsent()
                disableAnalytics()
              }}
            >
              Turn off
            </button>
          ) : (
            <button
              type="button"
              className="min-h-11 rounded-xl bg-brand-700 px-4 text-sm font-semibold text-on-brand transition-colors active:scale-[0.98]"
              onClick={() => {
                grantConsent()
                void initAnalytics()
              }}
            >
              Allow
            </button>
          )}
        </div>
      </SectionCard>

      <p className="pb-2 text-center text-xs text-ink-muted">FoodBuddy v{APP_VERSION}</p>

      {showDelete && (
        <DeleteAccountDialog
          email={session?.user.email ?? null}
          onCancel={() => setShowDelete(false)}
          onDeleted={() => {
            setShowDelete(false)
            void navigate({ to: '/' })
          }}
        />
      )}
    </div>
  )
}
