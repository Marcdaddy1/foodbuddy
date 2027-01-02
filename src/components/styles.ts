/** Shared control styles, so every field and button has the same edge and focus ring. */

export const fieldClass =
  'min-h-12 w-full min-w-0 rounded-xl border border-outline bg-surface px-4 text-base text-ink placeholder:text-ink-muted disabled:opacity-60'

export const primaryButton =
  'min-h-12 rounded-xl bg-brand-700 px-5 text-base font-semibold text-on-brand transition-colors active:scale-[0.98] disabled:opacity-60'

export const secondaryButton =
  'min-h-12 rounded-xl border border-outline px-5 text-base font-semibold text-ink transition-colors hover:bg-surface-muted active:scale-[0.98] disabled:opacity-60'

export const dangerButton =
  'min-h-12 rounded-xl bg-danger-500 px-5 text-base font-semibold text-on-danger transition-colors active:scale-[0.98] disabled:opacity-50'

export const iconButton =
  'flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-xl transition-colors active:scale-[0.98]'

export const cardClass = 'rounded-2xl bg-surface shadow-[0_8px_32px_rgba(23,29,20,0.08)]'
