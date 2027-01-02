import { useAnnouncerStore } from '../hooks/useAnnounce'

/** The one permanent live region. Mounted once, in the root layout. */
export function Announcer() {
  const message = useAnnouncerStore((s) => s.message)
  return (
    <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
      {message}
    </div>
  )
}
