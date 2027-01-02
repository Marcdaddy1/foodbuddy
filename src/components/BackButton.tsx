import { useCanGoBack, useRouter } from '@tanstack/react-router'
import { ArrowLeft } from 'lucide-react'
import { iconButton } from './styles'

/** Goes back to wherever they came from, or Home if the app opened here. */
export function BackButton() {
  const router = useRouter()
  const canGoBack = useCanGoBack()
  return (
    <button
      type="button"
      aria-label="Back"
      onClick={() => {
        if (canGoBack) router.history.back()
        else void router.navigate({ to: '/' })
      }}
      className={`${iconButton} text-ink hover:bg-surface`}
    >
      <ArrowLeft aria-hidden="true" size={24} strokeWidth={2} />
    </button>
  )
}
