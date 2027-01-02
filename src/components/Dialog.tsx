import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react'
import { onBackClose } from '../lib/native-back'

/**
 * The app's one pop-up. Uses the browser's own modal dialog, which moves focus
 * in, keeps it there, hides the page behind from screen readers, and gives
 * focus back on close. The phone's Back button closes it too.
 *
 * Put `data-autofocus` on the control that should have focus first.
 */
export function Dialog({
  labelledBy,
  onClose,
  locked = false,
  children,
}: {
  /** id of the heading that names this dialog. */
  labelledBy: string
  onClose: () => void
  /** True while something is in progress that closing would hide. */
  locked?: boolean
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const close = useRef(() => {})
  useEffect(() => {
    close.current = () => {
      if (!locked) onClose()
    }
  })

  useLayoutEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    dialog.showModal()
    dialog.querySelector<HTMLElement>('[data-autofocus]')?.focus()
    const stopListening = onBackClose(() => close.current())
    return () => {
      stopListening()
      dialog.close()
    }
  }, [])

  return (
    <dialog
      ref={ref}
      aria-labelledby={labelledBy}
      onCancel={(event) => {
        event.preventDefault()
        close.current()
      }}
      onClose={() => {
        // The browser can close it without asking first. Still open means this
        // is only React's development double-mount.
        if (ref.current && !ref.current.open) onClose()
      }}
      onClick={(event) => {
        // The backdrop belongs to the dialog element itself.
        if (event.target === ref.current) close.current()
      }}
      className="fixed inset-x-0 bottom-0 top-auto mx-auto mb-0 mt-auto max-h-[90dvh] w-full max-w-md overflow-y-auto overscroll-contain rounded-t-2xl bg-surface p-0 text-ink backdrop:bg-black/60 sm:bottom-auto sm:top-0 sm:my-auto sm:rounded-2xl"
    >
      <div className="p-6 pb-[calc(24px+env(safe-area-inset-bottom))]">{children}</div>
    </dialog>
  )
}
