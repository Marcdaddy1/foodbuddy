import { useCallback, useEffect, useRef, useState } from 'react'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { Capacitor } from '@capacitor/core'
import { Camera, ScanBarcode, X, ArrowRight } from 'lucide-react'
import { Dialog } from '../components/Dialog'
import { fieldClass, iconButton } from '../components/styles'
import { useAnnounce } from '../hooks/useAnnounce'
import { useScreen } from '../hooks/useScreen'
import { barcodeProblem } from '../lib/barcode'
import { isNativeScannerAvailable, scanOnce } from '../lib/native-scanner'

export const Route = createFileRoute('/scan')({
  component: ScanScreen,
})

/** localStorage key: user has seen the camera pre-permission explainer. */
const PRE_PROMPT_SEEN_KEY = 'foodbuddy-camera-preprompt-seen'

const NOT_INSTALLED =
  "Your phone needs Google's barcode scanner, and it wouldn't download. Check your connection and try again, or type the barcode below."

/** Only iPhones ask for camera permission. Android's scanner is Google's own. */
function scannerFailed(platform: string): string {
  return platform === 'ios'
    ? "The camera didn't open. Check that FoodBuddy can use the camera in Settings, or type the barcode below."
    : "The scanner didn't open. Try again, or type the barcode below."
}

function needsExplainer(): boolean {
  if (Capacitor.getPlatform() !== 'ios') return false
  try {
    return !localStorage.getItem(PRE_PROMPT_SEEN_KEY)
  } catch {
    return true
  }
}

/**
 * Scanner. Phone builds open the ML Kit scanner straight away. Typing the
 * barcode works everywhere and leads to the same product page. Always dark.
 */
function ScanScreen() {
  useScreen('Scan a barcode')
  const navigate = useNavigate()
  const [barcode, setBarcode] = useState('')
  const [barcodeError, setBarcodeError] = useState<string | null>(null)
  const [scanError, setScanError] = useState<string | null>(null)
  const [installing, setInstalling] = useState<number | null>(null)
  const [showExplainer, setShowExplainer] = useState(false)
  const [scanning, setScanning] = useState(false)
  const nativeAvailable = isNativeScannerAvailable()
  const autoLaunched = useRef(false)
  const input = useRef<HTMLInputElement>(null)
  useAnnounce(installing === null ? '' : 'Downloading the barcode scanner. This happens once.')

  // Replaces this screen, so Back from the product does not reopen the camera.
  const openProduct = useCallback(
    (code: string) =>
      void navigate({ to: '/product/$barcode', params: { barcode: code }, replace: true }),
    [navigate],
  )

  const launchScanner = useCallback(async () => {
    setScanError(null)
    setScanning(true)
    const outcome = await scanOnce(setInstalling)
    setInstalling(null)
    setScanning(false)
    if (outcome.status === 'scanned') openProduct(outcome.barcode)
    else if (outcome.status === 'not-installed') setScanError(NOT_INSTALLED)
    else if (outcome.status === 'error') setScanError(scannerFailed(Capacitor.getPlatform()))
    // 'cancelled' → stay on this screen quietly.
  }, [openProduct])

  function acceptExplainer() {
    try {
      localStorage.setItem(PRE_PROMPT_SEEN_KEY, '1')
    } catch {
      // Storage is off. The explainer shows again next time.
    }
    setShowExplainer(false)
    void launchScanner()
  }

  useEffect(() => {
    if (!nativeAvailable || autoLaunched.current) return
    autoLaunched.current = true
    if (needsExplainer()) setShowExplainer(true)
    else void launchScanner()
  }, [nativeAvailable, launchScanner])

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const problem = barcodeProblem(barcode)
    setBarcodeError(problem)
    if (problem) input.current?.focus()
    else openProduct(barcode.trim())
  }

  return (
    <div className="always-dark flex min-h-dvh flex-col bg-surface-muted text-ink">
      <header className="flex items-center justify-between gap-2 px-4 pt-[calc(12px+env(safe-area-inset-top))]">
        <span className="min-w-11" aria-hidden="true" />
        <h1 className="text-center font-heading text-base font-bold">Scan a barcode</h1>
        <Link to="/" aria-label="Close scanner" className={`${iconButton} hover:bg-ink/10`}>
          <X aria-hidden="true" size={24} strokeWidth={2} />
        </Link>
      </header>

      <div className="flex flex-1 flex-col items-center justify-center gap-4 px-8 py-6">
        {/* Viewfinder frame */}
        <div
          aria-hidden="true"
          className="relative h-44 w-full max-w-xs rounded-2xl border-2 border-dashed border-ink/30"
        >
          <span className="absolute -left-0.5 -top-0.5 h-8 w-8 rounded-tl-2xl border-l-4 border-t-4 border-brand-400" />
          <span className="absolute -right-0.5 -top-0.5 h-8 w-8 rounded-tr-2xl border-r-4 border-t-4 border-brand-400" />
          <span className="absolute -bottom-0.5 -left-0.5 h-8 w-8 rounded-bl-2xl border-b-4 border-l-4 border-brand-400" />
          <span className="absolute -bottom-0.5 -right-0.5 h-8 w-8 rounded-br-2xl border-b-4 border-r-4 border-brand-400" />
          <div className="flex h-full items-center justify-center">
            <ScanBarcode size={40} strokeWidth={2} className="text-ink-muted" />
          </div>
        </div>

        {nativeAvailable ? (
          <>
            <button
              type="button"
              onClick={() => void launchScanner()}
              disabled={scanning}
              className="flex min-h-12 items-center gap-2 rounded-xl bg-accent-500 px-5 text-base font-semibold text-on-accent transition-transform active:scale-[0.98] disabled:opacity-60"
            >
              <Camera aria-hidden="true" size={20} strokeWidth={2} />
              {scanning ? 'Opening scanner…' : 'Open the scanner'}
            </button>
            {installing !== null && (
              <div className="w-full max-w-xs text-center text-sm">
                <p>Downloading the barcode scanner. This happens once.</p>
                <progress
                  aria-label="Scanner download"
                  max={100}
                  value={installing}
                  className="mt-2 w-full accent-brand-400"
                />
              </div>
            )}
            {scanError && (
              <p role="alert" className="max-w-xs text-center text-sm font-medium text-danger-500">
                {scanError}
              </p>
            )}
          </>
        ) : (
          <p className="max-w-xs text-center text-sm text-ink-muted">
            The camera scanner is in the phone app. Here, type the barcode below.
          </p>
        )}
      </div>

      <form
        onSubmit={submit}
        noValidate
        className="mx-auto w-full max-w-md px-4 pb-[calc(24px+env(safe-area-inset-bottom))]"
      >
        <label className="text-sm font-medium" htmlFor="manual-barcode">
          Or type the numbers under the barcode
        </label>
        <div className="mt-1.5 flex gap-2">
          <input
            id="manual-barcode"
            ref={input}
            type="text"
            inputMode="numeric"
            autoComplete="off"
            maxLength={20}
            value={barcode}
            aria-invalid={barcodeError !== null}
            aria-describedby={barcodeError ? 'barcode-error' : undefined}
            onChange={(e) => {
              setBarcode(e.target.value.replace(/[^0-9]/g, ''))
              setBarcodeError(null)
            }}
            className={`${fieldClass} tabular-nums`}
          />
          <button
            type="submit"
            aria-label="Look up barcode"
            className="flex min-h-12 min-w-12 shrink-0 items-center justify-center rounded-xl bg-accent-500 text-on-accent transition-transform active:scale-[0.98]"
          >
            <ArrowRight aria-hidden="true" size={24} strokeWidth={2} />
          </button>
        </div>
        {barcodeError && (
          <p id="barcode-error" role="alert" className="mt-2 text-sm font-medium text-danger-500">
            {barcodeError}
          </p>
        )}
      </form>

      {showExplainer && (
        <Dialog labelledBy="explainer-title" onClose={() => setShowExplainer(false)}>
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-700 text-on-brand">
            <Camera aria-hidden="true" size={24} strokeWidth={2} />
          </span>
          <h2 id="explainer-title" className="mt-3 font-heading text-lg font-bold">
            FoodBuddy needs your camera
          </h2>
          <p className="mt-1 text-sm text-ink-muted">
            Only to read barcodes, right on your phone. No photos are stored or uploaded.
          </p>
          <button
            type="button"
            data-autofocus
            onClick={acceptExplainer}
            className="mt-4 min-h-12 w-full rounded-xl bg-accent-500 text-base font-semibold text-on-accent transition-transform active:scale-[0.98]"
          >
            Continue
          </button>
          <button
            type="button"
            onClick={() => setShowExplainer(false)}
            className="mt-2 min-h-11 w-full rounded-xl text-sm font-semibold text-ink-muted"
          >
            Not now, I&apos;ll type barcodes
          </button>
        </Dialog>
      )}
    </div>
  )
}
