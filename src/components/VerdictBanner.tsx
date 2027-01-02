import type { ReactNode } from 'react'
import { ShieldCheck, ShieldQuestionMark, TriangleAlert, OctagonX, type LucideIcon } from 'lucide-react'
import { VERDICT_LABEL, type Verdict, type VerdictResult } from '../stores/dietary-profile'

/**
 * Verdict presentation meta. Always icon + text label — color is never the
 * only signal (color-blind requirement, MASTER.md).
 */
const VERDICT_META: Record<
  Verdict,
  { label: string; Icon: LucideIcon; text: string; bg: string; border: string }
> = {
  safe: {
    label: VERDICT_LABEL.safe,
    Icon: ShieldCheck,
    text: 'text-verdict-safe',
    bg: 'bg-verdict-safe/10',
    border: 'border-verdict-safe',
  },
  caution: {
    label: VERDICT_LABEL.caution,
    Icon: TriangleAlert,
    text: 'text-verdict-caution',
    bg: 'bg-verdict-caution/10',
    border: 'border-verdict-caution',
  },
  avoid: {
    label: VERDICT_LABEL.avoid,
    Icon: OctagonX,
    text: 'text-verdict-avoid',
    bg: 'bg-verdict-avoid/10',
    border: 'border-verdict-avoid',
  },
  // Deliberately not a colour of the other three: this is not an answer.
  unchecked: {
    label: VERDICT_LABEL.unchecked,
    Icon: ShieldQuestionMark,
    text: 'text-ink',
    bg: 'bg-surface',
    border: 'border-ink/50',
  },
}

/**
 * Hero banner on the product verdict screen (component canon, MASTER.md).
 * `caveat` is the "check the label" line; `children` holds the setup buttons.
 * It is read out through Announcer, so it is not a live region itself.
 */
export function VerdictBanner({
  result,
  caveat,
  children,
}: {
  result: VerdictResult
  caveat?: string
  children?: ReactNode
}) {
  const meta = VERDICT_META[result.verdict]
  const { rule, reasons } = result
  return (
    <section
      aria-label="Verdict"
      className={`flex items-start gap-3 rounded-2xl border p-4 ${meta.bg} ${meta.border}`}
    >
      <meta.Icon aria-hidden="true" size={28} strokeWidth={2} className={`mt-0.5 shrink-0 ${meta.text}`} />
      <div className="min-w-0">
        <h2 className={`text-lg font-bold ${meta.text}`}>{meta.label}</h2>
        {reasons.length === 0 ? (
          <p className="mt-0.5 text-sm text-ink">{rule}</p>
        ) : (
          <ul className="mt-0.5 flex flex-col gap-1.5">
            {reasons.map((reason) => (
              <li key={reason.text} className="text-sm text-ink">
                <span className="font-medium">{reason.text}</span>
                {reason.note && <span className="mt-0.5 block text-ink-muted">{reason.note}</span>}
              </li>
            ))}
          </ul>
        )}
        {caveat && <p className="mt-2 text-sm text-ink-muted">{caveat}</p>}
        {children}
      </div>
    </section>
  )
}

/** Compact verdict chip for scan cards and history rows. */
export function VerdictChip({ verdict }: { verdict: Verdict }) {
  const meta = VERDICT_META[verdict]
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-semibold ${meta.bg} ${meta.border} ${meta.text}`}
    >
      <meta.Icon aria-hidden="true" size={14} strokeWidth={2} />
      {meta.label}
    </span>
  )
}
