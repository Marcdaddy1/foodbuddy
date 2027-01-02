/**
 * Hands a file to the user. A browser downloads it. The phone app has no
 * downloads, so it opens the phone's share screen, where "Save to Files" or
 * "Drive" are options.
 *
 * PRIVACY: an export holds dietary data. The app's own copy sits in the cache
 * only while it is being shared. It cannot be removed straight away, because
 * the app that receives it may still be reading, so it goes at the next start.
 */
import { Capacitor } from '@capacitor/core'
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem'
import { Share } from '@capacitor/share'

const EXPORT_FILE = 'foodbuddy-my-data.json'

export type SaveResult = 'downloaded' | 'shared' | 'cancelled' | 'failed'

/** Removes the app's own copy of the last export. */
export async function clearExportCopy(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return
  await Filesystem.deleteFile({ path: EXPORT_FILE, directory: Directory.Cache }).catch(
    () => undefined, // there was none
  )
}

export async function saveExport(payload: unknown): Promise<SaveResult> {
  const text = JSON.stringify(payload, null, 2)
  return Capacitor.isNativePlatform() ? shareFile(text) : downloadFile(text)
}

async function shareFile(text: string): Promise<SaveResult> {
  try {
    const { uri } = await Filesystem.writeFile({
      path: EXPORT_FILE,
      data: text,
      directory: Directory.Cache,
      encoding: Encoding.UTF8,
    })
    await Share.share({ title: 'My FoodBuddy data', files: [uri] })
    return 'shared'
  } catch (err) {
    await clearExportCopy()
    return /cancel/i.test(err instanceof Error ? err.message : '') ? 'cancelled' : 'failed'
  }
}

function downloadFile(text: string): SaveResult {
  try {
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = EXPORT_FILE
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
    // Revoke on the next tick so the download has taken the reference.
    setTimeout(() => URL.revokeObjectURL(url), 0)
    return 'downloaded'
  } catch {
    return 'failed'
  }
}
