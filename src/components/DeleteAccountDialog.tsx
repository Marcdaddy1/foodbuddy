import { useState } from 'react'
import { AlertTriangle, Loader2 } from 'lucide-react'
import { deleteAccount } from '../lib/account'
import { Dialog } from './Dialog'
import { dangerButton, fieldClass, secondaryButton } from './styles'

/** Typed confirmation — deletion is irreversible, so a stray tap must not do it. */
const CONFIRM_WORD = 'DELETE'

interface Props {
  email: string | null
  onCancel: () => void
  onDeleted: () => void
}

export function DeleteAccountDialog({ email, onCancel, onDeleted }: Props) {
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const confirmed = typed.trim().toUpperCase() === CONFIRM_WORD

  async function handleDelete() {
    if (!confirmed || busy) return
    setBusy(true)
    setError(null)
    const result = await deleteAccount()
    if (result.ok) {
      onDeleted()
    } else {
      setError(result.message)
      setBusy(false)
    }
  }

  return (
    <Dialog labelledBy="delete-account-title" onClose={onCancel} locked={busy}>
      <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-danger-500/12 text-danger-500">
        <AlertTriangle aria-hidden="true" size={24} strokeWidth={2} />
      </span>

      <h2 id="delete-account-title" className="mt-3 font-heading text-lg font-bold text-ink">
        Delete your account
      </h2>

      <p className="mt-2 text-sm break-words text-ink-muted">
        This permanently deletes {email ? <strong className="text-ink">{email}</strong> : 'your account'},
        with its scan history and saved dietary profile. It also clears your profile, scans and
        lists from this phone.
      </p>
      <p className="mt-2 text-sm font-semibold text-ink">This cannot be undone.</p>

      <label htmlFor="delete-confirm" className="mt-4 block text-sm font-medium text-ink">
        Type <span className="font-mono font-bold">{CONFIRM_WORD}</span> to confirm
      </label>
      <input
        id="delete-confirm"
        data-autofocus
        type="text"
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="characters"
        spellCheck={false}
        value={typed}
        disabled={busy}
        onChange={(e) => setTyped(e.target.value)}
        className={`mt-1 ${fieldClass}`}
      />

      {error && (
        <p role="alert" className="mt-3 text-sm font-medium text-danger-500">
          {error}
        </p>
      )}

      <div className="mt-5 flex flex-col gap-2">
        <button
          type="button"
          onClick={() => void handleDelete()}
          disabled={!confirmed || busy}
          className={`flex items-center justify-center gap-2 ${dangerButton}`}
        >
          {busy && (
            <Loader2 aria-hidden="true" size={18} strokeWidth={2} className="motion-safe:animate-spin" />
          )}
          {busy ? 'Deleting…' : 'Delete my account'}
        </button>
        <button type="button" onClick={onCancel} disabled={busy} className={secondaryButton}>
          Keep my account
        </button>
      </div>
    </Dialog>
  )
}
