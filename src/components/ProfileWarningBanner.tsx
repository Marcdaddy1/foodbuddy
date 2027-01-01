import { Link } from '@tanstack/react-router'
import type { ProfileWarning } from '../lib/profile-sync'

const COPY: Record<NonNullable<ProfileWarning>, { title: string; body: string }> = {
  checking: {
    title: 'Checking your saved allergies…',
    body: 'This verdict will update as soon as your dietary profile arrives.',
  },
  unreadable: {
    title: "We couldn't load your dietary profile",
    body: 'This verdict may not account for all your allergies. Open Profile to check your settings, and read the physical label.',
  },
  unconfirmed: {
    title: "We couldn't check your account for saved allergies",
    body: 'This verdict only uses what is set on this phone. Check your connection, and read the physical label.',
  },
  'other-owner': {
    title: 'This phone has a different account’s dietary profile',
    body: 'This verdict may not match your allergies. Open Profile to choose which one to use, and read the physical label.',
  },
}

/** Says out loud when the profile behind a verdict may be incomplete. */
export function ProfileWarningBanner({ warning }: { warning: NonNullable<ProfileWarning> }) {
  const { title, body } = COPY[warning]
  const checking = warning === 'checking'
  return (
    <div
      role={checking ? 'status' : 'alert'}
      className="rounded-2xl border border-verdict-caution/40 bg-verdict-caution/10 p-4"
    >
      <p className="text-sm font-bold text-verdict-caution">{title}</p>
      <p className="mt-1 text-sm text-ink-muted">{body}</p>
      {!checking && (
        <Link
          to="/profile"
          className="mt-3 inline-flex min-h-11 items-center rounded-xl bg-brand-700 px-4 text-sm font-semibold text-on-brand"
        >
          Open profile
        </Link>
      )}
    </div>
  )
}
