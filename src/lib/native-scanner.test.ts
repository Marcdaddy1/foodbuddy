import { beforeEach, describe, expect, it, vi } from 'vitest'
import { scanOnce } from './native-scanner'

const mocks = vi.hoisted(() => ({
  platform: 'android',
  available: vi.fn(),
  install: vi.fn(),
  scan: vi.fn(),
  remove: vi.fn(),
  listener: null as null | ((e: { state: number; progress?: number }) => void),
}))

vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => true, getPlatform: () => mocks.platform, isPluginAvailable: () => true },
}))
vi.mock('@capacitor/haptics', () => ({
  Haptics: { impact: () => Promise.resolve() },
  ImpactStyle: { Medium: 'MEDIUM' },
}))
vi.mock('@capacitor-mlkit/barcode-scanning', () => ({
  BarcodeFormat: {},
  GoogleBarcodeScannerModuleInstallState: { CANCELED: 3, COMPLETED: 4, FAILED: 5 },
  BarcodeScanner: {
    isGoogleBarcodeScannerModuleAvailable: mocks.available,
    installGoogleBarcodeScannerModule: mocks.install,
    scan: mocks.scan,
    addListener: async (_name: string, fn: typeof mocks.listener) => {
      mocks.listener = fn
      return { remove: mocks.remove }
    },
  },
}))

beforeEach(() => {
  vi.clearAllMocks()
  vi.useRealTimers()
  mocks.platform = 'android'
  mocks.available.mockResolvedValue({ available: true })
  mocks.install.mockResolvedValue(undefined)
  mocks.scan.mockResolvedValue({ barcodes: [{ rawValue: '5000159407236' }] })
})

describe('scanOnce', () => {
  it('opens straight away when the scanner is on the phone', async () => {
    expect(await scanOnce()).toEqual({ status: 'scanned', barcode: '5000159407236' })
    expect(mocks.install).not.toHaveBeenCalled()
  })

  it('downloads a missing scanner, reports progress, then scans', async () => {
    mocks.available.mockResolvedValueOnce({ available: false })
    mocks.install.mockImplementation(async () => {
      queueMicrotask(() => {
        mocks.listener?.({ state: 2, progress: 40 })
        mocks.listener?.({ state: 4, progress: 100 })
      })
    })
    const progress = vi.fn()
    expect((await scanOnce(progress)).status).toBe('scanned')
    expect(progress.mock.calls.flat()).toEqual([0, 40, 100])
    expect(mocks.remove).toHaveBeenCalled()
  })

  it.each([
    ['fails', () => queueMicrotask(() => mocks.listener?.({ state: 5 }))],
    ['is refused', () => Promise.reject(new Error('no Play services'))],
  ])('says so when the download %s, and never opens the scanner', async (_name, install) => {
    mocks.available.mockResolvedValue({ available: false })
    mocks.install.mockImplementation(async () => install())
    expect(await scanOnce()).toEqual({ status: 'not-installed' })
    expect(mocks.scan).not.toHaveBeenCalled()
  })

  it('stops waiting for a download that never ends', async () => {
    vi.useFakeTimers()
    mocks.available.mockResolvedValue({ available: false })
    const result = scanOnce()
    await vi.advanceTimersByTimeAsync(90_000)
    expect(await result).toEqual({ status: 'not-installed' })
  })

  it('does not look for the Google download on an iPhone', async () => {
    mocks.platform = 'ios'
    expect((await scanOnce()).status).toBe('scanned')
    expect(mocks.available).not.toHaveBeenCalled()
  })

  it('stays quiet when the user closes the scanner', async () => {
    mocks.scan.mockRejectedValue(new Error('scan canceled.'))
    expect(await scanOnce()).toEqual({ status: 'cancelled' })
  })
})
