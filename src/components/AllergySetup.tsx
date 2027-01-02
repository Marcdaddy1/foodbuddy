import { Link } from '@tanstack/react-router'
import { ShieldQuestionMark } from 'lucide-react'
import { useProfileWarning } from '../lib/profile-sync'
import { hasAnsweredAllergies, useDietaryProfileStore, useVerdictProfile } from '../stores/dietary-profile'

/** The two ways to answer "what should we check for?". */
export function AllergySetupActions() {
  const setNoAllergies = useDietaryProfileStore((s) => s.setNoAllergies)
  return (
    <div className="mt-3 flex flex-wrap gap-2">
      <Link
        to="/profile"
        className="inline-flex min-h-11 items-center rounded-xl bg-brand-700 px-4 text-sm font-semibold text-on-brand transition-transform active:scale-[0.98]"
      >
        Add my allergies
      </Link>
      <button
        type="button"
        onClick={() => setNoAllergies(true)}
        className="min-h-11 rounded-xl border border-outline px-4 text-sm font-semibold text-ink transition-transform active:scale-[0.98]"
      >
        I have none
      </button>
    </div>
  )
}

/** Home card. Gone once answered, or while the real profile is still unknown. */
export function AllergySetupCard() {
  const profile = useVerdictProfile()
  const warning = useProfileWarning()
  if (warning || hasAnsweredAllergies(profile)) return null
  return (
    <section
      aria-labelledby="allergy-setup-title"
      className="rounded-2xl bg-surface p-4 shadow-[0_8px_32px_rgba(23,29,20,0.08)]"
    >
      <div className="flex items-start gap-3">
        <ShieldQuestionMark aria-hidden="true" size={28} strokeWidth={2} className="mt-0.5 shrink-0 text-brand-700" />
        <div>
          <h2 id="allergy-setup-title" className="text-lg font-bold text-ink">
            Do you have any food allergies?
          </h2>
          <p className="mt-0.5 text-sm text-ink-muted">
            Tell us before you scan. Until then, we can&apos;t say if a product is safe for you.
          </p>
          <AllergySetupActions />
        </div>
      </div>
    </section>
  )
}
