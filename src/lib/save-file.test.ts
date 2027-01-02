import { beforeEach, describe, expect, it, vi } from 'vitest'
import { saveExport } from './save-file'

const mocks = vi.hoisted(() => ({ native: true, write: vi.fn(), remove: vi.fn(), share: vi.fn() }))
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => mocks.native } }))
vi.mock('@capacitor/filesystem', () => ({
  Directory: { Cache: 'CACHE' },
  Encoding: { UTF8: 'utf8' },
  Filesystem: { writeFile: mocks.write, deleteFile: mocks.remove },
}))
vi.mock('@capacitor/share', () => ({ Share: { share: mocks.share } }))

beforeEach(() => {
  vi.clearAllMocks()
  mocks.native = true
  mocks.write.mockResolvedValue({ uri: 'file:///cache/x.json' })
  mocks.remove.mockResolvedValue(undefined)
  mocks.share.mockResolvedValue({})
})

describe('saveExport', () => {
  it('opens the share screen on a phone, with the file', async () => {
    expect(await saveExport({ a: 1 })).toBe('shared')
    expect(mocks.share).toHaveBeenCalledWith(expect.objectContaining({ files: ['file:///cache/x.json'] }))
  })

  it('never claims success when cancelled or failed, and removes the copy', async () => {
    mocks.share.mockRejectedValue(new Error('Share canceled'))
    expect(await saveExport({})).toBe('cancelled')
    mocks.write.mockRejectedValue(new Error('disk full'))
    expect(await saveExport({})).toBe('failed')
    expect(mocks.remove).toHaveBeenCalledTimes(2)
  })

  it('downloads in a browser', async () => {
    mocks.native = false
    URL.createObjectURL = vi.fn(() => 'blob:x')
    URL.revokeObjectURL = vi.fn()
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    expect(await saveExport({})).toBe('downloaded')
    expect(click).toHaveBeenCalled()
    expect(mocks.share).not.toHaveBeenCalled()
  })
})
