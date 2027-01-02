import { useMemo, useState } from 'react'
import { createFileRoute, Link } from '@tanstack/react-router'
import { Search, ScanLine } from 'lucide-react'
import { Dialog } from '../components/Dialog'
import { cardClass, dangerButton, fieldClass, secondaryButton } from '../components/styles'
import { VerdictChip } from '../components/VerdictBanner'
import { useAuth } from '../hooks/useAuth'
import {
  HISTORY_LIMIT,
  useCurrentVerdict,
  useScanHistory,
  type ScanHistoryEntry,
} from '../hooks/useScanHistory'
import { useScreen } from '../hooks/useScreen'
import { gradeForScore } from '../lib/scoring'
import { usePhoneScansStore } from '../stores/phone-scans'

export const Route = createFileRoute('/history')({
  component: HistoryScreen,
})

function dayLabel(date: Date): string {
  const today = new Date()
  const yesterday = new Date()
  yesterday.setDate(today.getDate() - 1)
  const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString()
  if (sameDay(date, today)) return 'Today'
  if (sameDay(date, yesterday)) return 'Yesterday'
  return date.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })
}

function HistoryScreen() {
  useScreen('History')
  const [query, setQuery] = useState('')
  const [confirmClear, setConfirmClear] = useState(false)
  const { session, loading: checkingSession } = useAuth()
  const { scans, loading, failed, retry } = useScanHistory(session?.user.id)
  const currentVerdict = useCurrentVerdict()
  const phoneCount = usePhoneScansStore((s) => s.scans.length)
  const clearScans = usePhoneScansStore((s) => s.clearScans)

  const groups = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const byDay = new Map<string, ScanHistoryEntry[]>()
    for (const scan of scans) {
      const text = `${scan.product?.name ?? ''} ${scan.product?.brand ?? ''} ${scan.barcode}`
      if (needle && !text.toLowerCase().includes(needle)) continue
      const label = dayLabel(scan.scannedAt)
      byDay.set(label, [...(byDay.get(label) ?? []), scan])
    }
    return [...byDay.entries()]
  }, [scans, query])

  const busy = checkingSession || loading

  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-4 px-4 pb-[calc(96px+env(safe-area-inset-bottom))] pt-[calc(16px+env(safe-area-inset-top))]">
      <header>
        <h1 className="text-2xl font-bold text-ink">History</h1>
        <p className="mt-0.5 text-sm text-ink-muted">
          Checked against your profile as it is now.
          {!checkingSession && !session && ' Kept on this phone.'}
        </p>
      </header>

      {scans.length > 0 && (
        <div className="relative">
          <Search
            aria-hidden="true"
            size={20}
            strokeWidth={2}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted"
          />
          <label className="sr-only" htmlFor="history-search">
            Search scans
          </label>
          <input
            id="history-search"
            type="search"
            placeholder="Search scans"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className={`${fieldClass} pl-10`}
          />
        </div>
      )}

      {failed && (
        // A failed load must never look like "you have no scans".
        <section role="alert" className={`flex flex-col items-start gap-3 p-4 ${cardClass}`}>
          <div>
            <h2 className="text-base font-bold text-ink">
              We couldn&apos;t load the scans in your account
            </h2>
            <p className="mt-0.5 text-sm text-ink-muted">
              They&apos;re still there. Check your connection and try again.
            </p>
          </div>
          <button
            type="button"
            onClick={retry}
            className="min-h-11 rounded-xl bg-brand-700 px-5 text-sm font-semibold text-on-brand transition-colors active:scale-[0.98]"
          >
            Try again
          </button>
        </section>
      )}

      {busy ? (
        <div aria-busy="true" className="flex flex-col gap-2">
          <span className="sr-only">Loading your scan history…</span>
          {[0, 1, 2].map((i) => (
            <div key={i} aria-hidden="true" className="h-[76px] animate-pulse rounded-2xl bg-ink/10" />
          ))}
        </div>
      ) : groups.length > 0 ? (
        groups.map(([label, dayScans]) => (
          <section key={label} aria-label={label}>
            <h2 className="px-1 text-sm font-semibold text-ink-muted">{label}</h2>
            <ul className="mt-2 flex flex-col gap-2">
              {dayScans.map((scan) => (
                <li key={scan.id}>
                  <Link
                    to="/product/$barcode"
                    params={{ barcode: scan.barcode }}
                    className={`flex min-h-11 flex-wrap items-center gap-x-3 gap-y-2 p-4 transition-transform active:scale-[0.98] ${cardClass}`}
                  >
                    {/* Takes the whole row when the text is too big to share it. */}
                    <span className="min-w-[45%] flex-[1_1_0%]">
                      <span className="line-clamp-2 text-sm font-semibold break-words text-ink">
                        {scan.product?.name ?? `Barcode ${scan.barcode}`}
                      </span>
                      <span className="block text-sm break-words text-ink-muted">
                        {scan.product?.brand ? `${scan.product.brand} · ` : ''}
                        {scan.scannedAt.toLocaleTimeString(undefined, {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </span>
                    <span className="flex flex-wrap items-center gap-2">
                      {scan.score !== null && (
                        <span className="text-base font-bold tabular-nums text-ink">
                          {scan.score}
                          <span className="text-xs font-semibold text-ink-muted">
                            {' '}
                            · {gradeForScore(scan.score)}
                          </span>
                        </span>
                      )}
                      <VerdictChip verdict={currentVerdict(scan.product)} />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))
      ) : query ? (
        <section className={`p-8 text-center ${cardClass}`}>
          <h2 className="text-base font-bold text-ink">No scans match your search</h2>
          <p className="mt-1 text-sm text-ink-muted">Try a different product or brand name.</p>
        </section>
      ) : (
        !failed && (
          <section className={`flex flex-col items-center gap-3 p-8 text-center ${cardClass}`}>
            <ScanLine aria-hidden="true" size={40} strokeWidth={2} className="text-ink-muted" />
            <h2 className="text-base font-bold text-ink">No scans yet</h2>
            <p className="text-sm text-ink-muted">Scan your first product to start your history.</p>
            <Link
              to="/scan"
              className="mt-1 flex min-h-11 items-center gap-2 rounded-xl bg-brand-700 px-5 font-semibold text-on-brand transition-transform active:scale-[0.98]"
            >
              <ScanLine aria-hidden="true" size={20} strokeWidth={2} />
              Scan a product
            </Link>
          </section>
        )
      )}

      {!busy && scans.length >= HISTORY_LIMIT && !query && (
        <p className="px-1 text-sm text-ink-muted">Showing your latest {HISTORY_LIMIT} scans.</p>
      )}

      {phoneCount > 0 && (
        <div className="px-1">
          {session && (
            <p className="text-sm text-ink-muted">
              Scans made while signed out stay on this phone. They aren&apos;t added to your account.
            </p>
          )}
          <button
            type="button"
            onClick={() => setConfirmClear(true)}
            className="min-h-11 text-sm font-semibold text-danger-500 underline underline-offset-2"
          >
            Clear scans on this phone
          </button>
        </div>
      )}

      {confirmClear && (
        <Dialog labelledBy="clear-title" onClose={() => setConfirmClear(false)}>
          <h2 id="clear-title" className="text-lg font-bold">
            Clear the scans on this phone?
          </h2>
          <p className="mt-1 text-sm text-ink-muted">
            You can&apos;t undo this.{session && ' Scans in your account stay.'}
          </p>
          <div className="mt-4 flex flex-col gap-2">
            <button
              type="button"
              className={dangerButton}
              onClick={() => {
                clearScans()
                setConfirmClear(false)
              }}
            >
              Clear scans
            </button>
            <button
              type="button"
              data-autofocus
              onClick={() => setConfirmClear(false)}
              className={secondaryButton}
            >
              Keep them
            </button>
          </div>
        </Dialog>
      )}
    </div>
  )
}
