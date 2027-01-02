/**
 * Messages for screen readers.
 *
 * A live region only speaks when its text CHANGES, so a banner that arrives
 * already filled in is often skipped. One region stays mounted in the root
 * layout (Announcer.tsx) and screens write into it.
 *
 * PRIVACY: messages can name an allergy. They stay in the page; never log them.
 */
import { useEffect } from 'react'
import { create } from 'zustand'

interface AnnouncerState {
  message: string
  announce: (message: string) => void
}

export const useAnnouncerStore = create<AnnouncerState>()((set) => ({
  message: '',
  announce: (message) => set({ message }),
}))

/** Speaks `message` whenever it changes, and goes quiet when the screen closes. */
export function useAnnounce(message: string): void {
  const announce = useAnnouncerStore((s) => s.announce)
  useEffect(() => {
    announce(message)
  }, [announce, message])
  useEffect(() => () => announce(''), [announce])
}
