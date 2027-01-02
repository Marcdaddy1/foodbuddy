/**
 * Native barcode scanning via @capacitor-mlkit/barcode-scanning.
 *
 * Uses the plugin's `scan()` one-shot API: on Android this is the Google
 * code scanner (own fullscreen UI with torch + autofocus, on-device ML Kit,
 * no CAMERA permission required); on iOS it presents the plugin's scanner
 * UI (requires NSCameraUsageDescription, added to Info.plist).
 *
 * On the web build none of this is reachable — `isNativeScannerAvailable()`
 * gates every call and the scan screen falls back to manual entry.
 */
import { Capacitor } from '@capacitor/core'
import { Haptics, ImpactStyle } from '@capacitor/haptics'
import {
  BarcodeFormat,
  BarcodeScanner,
  GoogleBarcodeScannerModuleInstallState as InstallState,
} from '@capacitor-mlkit/barcode-scanning'

/** Retail formats only (PRD F1): EAN-8/13, UPC-A/E. */
const RETAIL_FORMATS = [
  BarcodeFormat.Ean13,
  BarcodeFormat.Ean8,
  BarcodeFormat.UpcA,
  BarcodeFormat.UpcE,
]

export function isNativeScannerAvailable(): boolean {
  return Capacitor.isNativePlatform()
}

export type ScanOutcome =
  | { status: 'scanned'; barcode: string }
  | { status: 'cancelled' }
  | { status: 'unavailable' }
  /** Google's scanner is not on this phone and could not be downloaded. */
  | { status: 'not-installed' }
  | { status: 'error'; message: string }

/** Give up waiting for the download, so nobody is stuck on a dead screen. */
const INSTALL_TIMEOUT_MS = 90_000

/**
 * On Android the scanner is a separate Google download. The Play Store fetches
 * it with the app, but a copy installed any other way may not have it, and
 * `scan()` refuses to open until it does.
 *
 * @returns true once the scanner is on the phone.
 */
async function ensureScannerInstalled(onProgress: (percent: number) => void): Promise<boolean> {
  if (Capacitor.getPlatform() !== 'android') return true
  const isReady = async () =>
    (await BarcodeScanner.isGoogleBarcodeScannerModuleAvailable()).available
  if (await isReady()) return true

  onProgress(0)
  let finish: (ok: boolean) => void = () => {}
  const finished = new Promise<boolean>((resolve) => {
    finish = resolve
  })
  const listener = await BarcodeScanner.addListener(
    'googleBarcodeScannerModuleInstallProgress',
    ({ state, progress }) => {
      if (progress !== undefined) onProgress(progress)
      if (state === InstallState.COMPLETED) finish(true)
      if (state === InstallState.FAILED || state === InstallState.CANCELED) finish(false)
    },
  )
  const timer = setTimeout(() => finish(false), INSTALL_TIMEOUT_MS)
  try {
    await BarcodeScanner.installGoogleBarcodeScannerModule()
    await finished
  } catch {
    // It also throws when the scanner turned up in the meantime.
  } finally {
    clearTimeout(timer)
    void listener.remove()
  }
  return isReady()
}

/**
 * Open the native scanner and resolve with a single barcode.
 * Fires a light haptic on successful detection.
 *
 * @param onInstalling called with 0–100 while the scanner itself downloads.
 */
export async function scanOnce(
  onInstalling: (percent: number) => void = () => {},
): Promise<ScanOutcome> {
  if (!isNativeScannerAvailable()) return { status: 'unavailable' }

  try {
    if (!(await ensureScannerInstalled(onInstalling))) return { status: 'not-installed' }
    const { barcodes } = await BarcodeScanner.scan({ formats: RETAIL_FORMATS })
    const value = barcodes[0]?.rawValue?.trim()
    if (!value) return { status: 'cancelled' }
    void Haptics.impact({ style: ImpactStyle.Medium }).catch(() => undefined)
    return { status: 'scanned', barcode: value }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    // The plugin rejects with "canceled" when the user closes the scanner.
    if (/cancel/i.test(message)) return { status: 'cancelled' }
    return { status: 'error', message }
  }
}
