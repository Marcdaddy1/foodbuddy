import { useState, type ReactNode } from 'react'
import { AlertTriangle, CloudCheck, CloudOff, CloudUpload, Info, Loader2, X } from 'lucide-react'
import { useDietaryProfileStore } from '../stores/dietary-profile'
import {
  resolveOtherOwner,
  saveToAccount,
  stopSaving,
  syncProfile,
  useProfileSyncStore,
} from '../lib/profile-sync'

const PRIVACY_URL = 'https://marcdaddy1.github.io/foodbuddy/privacy/'

const primary =
  'min-h-11 rounded-xl bg-brand-700 px-4 text-sm font-semibold text-on-brand transition-colors active:scale-[0.98] disabled:opacity-60'
const secondary =
  'min-h-11 rounded-xl border border-outline px-4 text-sm font-semibold text-ink transition-colors hover:bg-surface-muted active:scale-[0.98] disabled:opacity-60'
const danger =
  'min-h-11 rounded-xl bg-danger-500 px-4 text-sm font-semibold text-on-danger transition-colors active:scale-[0.98] disabled:opacity-60'

function Card({ title, icon, children }: { title: string; icon?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-2xl bg-surface p-4 shadow-[0_8px_32px_rgba(23,29,20,0.08)]">
      <h2 className="flex items-center gap-2 font-heading text-base font-bold text-ink">
        {icon}
        {title}
      </h2>
      <div className="mt-2 flex flex-col gap-3 text-sm text-ink-muted">{children}</div>
    </section>
  )
}

/** A destructive action behind one extra tap. */
function ConfirmAction({
  label,
  question,
  confirmLabel,
  onConfirm,
}: {
  label: string
  question: string
  confirmLabel: string
  /** Returns an error message, or null when it worked. */
  onConfirm: () => Promise<string | null>
}) {
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (!asking) {
    return (
      <button type="button" className={`${secondary} self-start`} onClick={() => setAsking(true)}>
        {label}
      </button>
    )
  }
  return (
    <div className="flex flex-col gap-3 border-t border-ink/10 pt-3">
      <p className="font-medium text-ink">{question}</p>
      {error && (
        <p role="alert" className="font-medium text-danger-500">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={danger}
          disabled={busy}
          onClick={async () => {
            setBusy(true)
            setError(null)
            const message = await onConfirm()
            setBusy(false)
            setError(message)
            if (message === null) setAsking(false)
          }}
        >
          {confirmLabel}
        </button>
        <button type="button" className={secondary} disabled={busy} onClick={() => setAsking(false)}>
          Cancel
        </button>
      </div>
    </div>
  )
}

function NoticeCard() {
  const notice = useProfileSyncStore((s) => s.notice)
  const dismiss = useProfileSyncStore((s) => s.dismissNotice)
  if (!notice) return null
  return (
    <section
      role="status"
      className="flex items-start gap-2 rounded-2xl border border-brand-700/30 bg-surface p-4 text-sm text-ink"
    >
      <Info aria-hidden="true" size={20} strokeWidth={2} className="mt-0.5 shrink-0 text-brand-700" />
      <p className="flex-1">
        {notice === 'merged'
          ? 'We combined the profile on this phone with the one in your account and kept the stricter setting each time. Something you removed may be back, so check the lists below.'
          : 'This phone had a different account’s dietary profile. It now shows yours.'}
      </p>
      <button
        type="button"
        aria-label="Dismiss"
        onClick={dismiss}
        className="-m-2 flex min-h-11 min-w-11 items-center justify-center rounded-xl text-ink-muted"
      >
        <X aria-hidden="true" size={20} strokeWidth={2} />
      </button>
    </section>
  )
}

/** Shown when the stored profile could not be read, until the user checks it. */
function ReviewCard() {
  const hydration = useDietaryProfileStore((s) => s.hydration)
  const confirmReviewed = useDietaryProfileStore((s) => s.confirmReviewed)
  if (hydration !== 'failed') return null
  return (
    <section
      role="alert"
      className="rounded-2xl border border-verdict-caution/40 bg-verdict-caution/10 p-4 text-sm"
    >
      <p className="font-bold text-verdict-caution">We couldn&apos;t load your dietary profile</p>
      <p className="mt-1 text-ink-muted">
        Some or all of your settings may be missing. Set your allergies again below, then confirm.
      </p>
      <button type="button" className={`${primary} mt-3`} onClick={confirmReviewed}>
        My profile is correct
      </button>
    </section>
  )
}

function SyncStatusCard() {
  const status = useProfileSyncStore((s) => s.status)
  const unsaved = useDietaryProfileStore((s) => s.sync.dirty)
  const savedBefore = useDietaryProfileStore((s) => s.sync.ownerId !== null)
  const needsReview = useDietaryProfileStore((s) => s.hydration === 'failed')
  const reset = useDietaryProfileStore((s) => s.reset)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  const stop = (
    <ConfirmAction
      label="Stop saving to my account"
      question="This deletes the copy in your account and stops other phones getting updates. The profile on this phone stays."
      confirmLabel="Delete account copy"
      onConfirm={async () =>
        (await stopSaving()) ? null : "We couldn't delete it just now. Check your connection and try again."
      }
    />
  )

  if (status === 'signed-out') {
    if (!savedBefore) return null
    return (
      <Card title="You're signed out">
        <p>
          Your dietary profile is still on this phone so verdicts keep working. Anything you add now
          is saved when you sign back in. To remove something for good, sign in first.
        </p>
        <ConfirmAction
          label="Remove it from this phone"
          question="Without a profile, verdicts won't account for your allergies. Changes not yet saved to your account will be lost."
          confirmLabel="Remove from this phone"
          onConfirm={async () => {
            reset()
            return null
          }}
        />
      </Card>
    )
  }

  if (status === 'checking') {
    return (
      <Card title="Checking your account">
        <p role="status">Looking for a saved dietary profile…</p>
      </Card>
    )
  }

  if (status === 'other-owner') {
    const choose = async (choice: 'keep' | 'fresh') => {
      setBusy(true)
      await resolveOtherOwner(choice)
      setBusy(false)
    }
    return (
      <Card
        title="Whose profile is this?"
        icon={<AlertTriangle aria-hidden="true" size={20} strokeWidth={2} className="text-verdict-caution" />}
      >
        <p>
          The dietary profile on this phone was saved by a different account. Verdicts may not match
          your allergies until you choose.
        </p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={primary} disabled={busy} onClick={() => void choose('fresh')}>
            Not mine, use my own
          </button>
          <button type="button" className={secondary} disabled={busy} onClick={() => void choose('keep')}>
            It&apos;s mine, keep it
          </button>
        </div>
        <p className="text-xs">
          &ldquo;Use my own&rdquo; removes it from this phone, including any changes that account
          hasn&apos;t saved yet.
        </p>
      </Card>
    )
  }

  if (status === 'off') {
    return (
      <Card
        title="Save your profile to your account?"
        icon={<CloudUpload aria-hidden="true" size={20} strokeWidth={2} className="text-brand-700" />}
      >
        <p>Right now it only lives on this phone. Lose the phone or reinstall and it&apos;s gone.</p>
        <p>
          If you agree, we store your allergies, intolerances, diet patterns and avoid list in your
          account. This is health information. We use it only to work out your verdicts and keep
          your devices matched, and hold it in the EU. You can stop at any time, which deletes the
          account copy.{' '}
          <a
            href={PRIVACY_URL}
            target="_blank"
            rel="noreferrer"
            className="font-semibold text-brand-700 underline"
          >
            Privacy policy
          </a>
        </p>
        {needsReview && <p className="font-medium text-ink">Confirm your profile above first.</p>}
        {failed && (
          <p role="alert" className="font-medium text-danger-500">
            We couldn&apos;t save it. Check your connection and try again.
          </p>
        )}
        <button
          type="button"
          className={`${primary} self-start`}
          disabled={busy || needsReview}
          onClick={async () => {
            setBusy(true)
            setFailed(false)
            const ok = await saveToAccount()
            setBusy(false)
            setFailed(!ok)
          }}
        >
          I agree, save my health data
        </button>
      </Card>
    )
  }

  if (status === 'error') {
    return (
      <Card
        title={unsaved ? 'Not saved to your account yet' : "Can't reach your account"}
        icon={<CloudOff aria-hidden="true" size={20} strokeWidth={2} className="text-verdict-caution" />}
      >
        <p role="status">
          Your settings are kept on this phone and used for verdicts. We&apos;ll keep trying.
        </p>
        <button type="button" className={`${secondary} self-start`} onClick={() => void syncProfile()}>
          Try now
        </button>
      </Card>
    )
  }

  const saving = status === 'saving' || unsaved
  return (
    <Card
      title={saving ? 'Saving…' : 'Saved to your account'}
      icon={
        saving ? (
          <Loader2
            aria-hidden="true"
            size={20}
            strokeWidth={2}
            className="text-brand-700 motion-safe:animate-spin"
          />
        ) : (
          <CloudCheck aria-hidden="true" size={20} strokeWidth={2} className="text-brand-700" />
        )
      }
    >
      <p>Changes save by themselves and show up on your other devices.</p>
      {savedBefore && stop}
    </Card>
  )
}

/** Everything about where the dietary profile is kept, including consent. */
export function ProfileSyncCard() {
  return (
    <>
      <ReviewCard />
      <NoticeCard />
      <SyncStatusCard />
    </>
  )
}
