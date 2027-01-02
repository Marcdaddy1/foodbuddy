import { FlaskConical, Leaf, ShieldAlert, HelpCircle, Scale, type LucideIcon } from 'lucide-react'
import type { NormalizedIngredient, RiskClass } from '../lib/off/types'
import { allergenLabel } from '../stores/dietary-profile'

/** Risk chip meta — always icon + label, never color-only (MASTER.md). */
const RISK_META: Record<RiskClass, { label: string; Icon: LucideIcon; text: string; bg: string }> = {
  allergen: { label: 'Allergen', Icon: ShieldAlert, text: 'text-verdict-avoid', bg: 'bg-verdict-avoid/10' },
  additive: { label: 'Additive', Icon: FlaskConical, text: 'text-verdict-caution', bg: 'bg-verdict-caution/10' },
  controversial: { label: 'Debated', Icon: Scale, text: 'text-verdict-caution', bg: 'bg-verdict-caution/10' },
  unknown: { label: 'Unverified', Icon: HelpCircle, text: 'text-ink-muted', bg: 'bg-ink/5' },
  benign: { label: 'Benign', Icon: Leaf, text: 'text-verdict-safe', bg: 'bg-verdict-safe/10' },
}

/** IngredientRow (component canon, MASTER.md): name, any allergens, risk chip. */
export function IngredientRow({ ingredient }: { ingredient: NormalizedIngredient }) {
  const meta = RISK_META[ingredient.riskClass]
  const allergens = ingredient.allergenTags.map((tag) => allergenLabel(tag).toLowerCase())
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2">
      <span className="min-w-[45%] flex-[1_1_0%] text-[15px] break-words text-ink">
        {ingredient.name}
        {allergens.length > 0 && (
          <span className="block text-sm text-ink-muted">Contains {allergens.join(', ')}</span>
        )}
      </span>
      <span
        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ${meta.bg} ${meta.text}`}
      >
        <meta.Icon aria-hidden="true" size={14} strokeWidth={2} />
        {meta.label}
      </span>
    </div>
  )
}
