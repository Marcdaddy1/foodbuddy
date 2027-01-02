import { useState } from 'react'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { Check, ChevronRight, ListChecks, Pencil, Plus, Trash2, X } from 'lucide-react'
import { BackButton } from '../components/BackButton'
import { Dialog } from '../components/Dialog'
import {
  cardClass,
  dangerButton,
  fieldClass,
  iconButton,
  primaryButton,
  secondaryButton,
} from '../components/styles'
import { useScreen } from '../hooks/useScreen'
import { MAX_NAME_LENGTH, useListsStore, type ShoppingList } from '../stores/lists'

export const Route = createFileRoute('/lists')({
  // The open list is part of the address, so Back closes it.
  validateSearch: (search: Record<string, unknown>): { list?: string } =>
    typeof search.list === 'string' ? { list: search.list } : {},
  component: ListsScreen,
})

const PAGE =
  'mx-auto flex w-full max-w-md flex-col gap-4 px-4 pb-[calc(96px+env(safe-area-inset-bottom))]'

function ListsScreen() {
  const { list: openId } = Route.useSearch()
  const open = useListsStore((s) => s.lists.find((list) => list.id === openId))
  return open ? <OpenList key={open.id} list={open} /> : <AllLists />
}

function toGet(list: ShoppingList): string {
  const left = list.items.filter((item) => !item.checked).length
  if (list.items.length === 0) return 'Nothing on it yet'
  return left === 0 ? 'All done' : `${left} to get`
}

/** One text box and a plus button. */
function AddForm({
  label,
  buttonLabel,
  onAdd,
}: {
  label: string
  buttonLabel: string
  onAdd: (name: string) => void
}) {
  const [name, setName] = useState('')
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        if (!name.trim()) return
        onAdd(name)
        setName('')
      }}
    >
      <label className="text-sm font-medium text-ink" htmlFor="add-name">
        {label}
      </label>
      <div className="mt-1.5 flex gap-2">
        <input
          id="add-name"
          type="text"
          autoComplete="off"
          maxLength={MAX_NAME_LENGTH}
          value={name}
          onChange={(e) => setName(e.target.value)}
          className={fieldClass}
        />
        <button
          type="submit"
          aria-label={buttonLabel}
          className="flex min-h-12 min-w-12 shrink-0 items-center justify-center rounded-xl bg-brand-700 text-on-brand transition-transform active:scale-[0.98]"
        >
          <Plus aria-hidden="true" size={24} strokeWidth={2} />
        </button>
      </div>
    </form>
  )
}

function AllLists() {
  useScreen('Lists')
  const navigate = useNavigate()
  const lists = useListsStore((s) => s.lists)
  const addList = useListsStore((s) => s.addList)

  return (
    <div className={`${PAGE} pt-[calc(16px+env(safe-area-inset-top))]`}>
      <header>
        <h1 className="text-2xl font-bold text-ink">Lists</h1>
        <p className="mt-0.5 text-sm text-ink-muted">Shopping lists, kept on this phone.</p>
      </header>

      <AddForm
        label="New list"
        buttonLabel="Create list"
        onAdd={(name) => {
          const id = addList(name)
          if (id) void navigate({ to: '/lists', search: { list: id } })
        }}
      />

      {lists.length === 0 ? (
        <section className={`flex flex-col items-center gap-3 p-8 text-center ${cardClass}`}>
          <ListChecks aria-hidden="true" size={40} strokeWidth={2} className="text-ink-muted" />
          <h2 className="text-base font-bold text-ink">No lists yet</h2>
          <p className="text-sm text-ink-muted">Name one above, like &ldquo;Weekly shop&rdquo;.</p>
        </section>
      ) : (
        <ul className="flex flex-col gap-2">
          {lists.map((list) => (
            <li key={list.id}>
              <Link
                to="/lists"
                search={{ list: list.id }}
                className={`flex min-h-11 items-center justify-between gap-3 p-4 transition-transform active:scale-[0.98] ${cardClass}`}
              >
                <span className="min-w-0">
                  <span className="block font-semibold break-words text-ink">{list.name}</span>
                  <span className="block text-sm text-ink-muted">{toGet(list)}</span>
                </span>
                <ChevronRight aria-hidden="true" size={20} strokeWidth={2} className="shrink-0 text-ink-muted" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function OpenList({ list }: { list: ShoppingList }) {
  useScreen(list.name)
  const navigate = useNavigate()
  const { addItem, toggleItem, removeItem, renameList, removeList } = useListsStore.getState()
  const [popUp, setPopUp] = useState<'rename' | 'delete' | null>(null)
  const [newName, setNewName] = useState(list.name)
  const close = () => setPopUp(null)

  return (
    <div className={`${PAGE} pt-[calc(12px+env(safe-area-inset-top))]`}>
      <header className="flex items-start gap-1">
        <BackButton />
        <div className="min-w-0 flex-1 py-1.5">
          <h1 className="text-xl font-bold break-words text-ink">{list.name}</h1>
          <p className="text-sm text-ink-muted">{toGet(list)}</p>
        </div>
        <button
          type="button"
          aria-label="Rename list"
          onClick={() => {
            setNewName(list.name)
            setPopUp('rename')
          }}
          className={`${iconButton} text-ink-muted hover:text-ink`}
        >
          <Pencil aria-hidden="true" size={20} strokeWidth={2} />
        </button>
        <button
          type="button"
          aria-label="Delete list"
          onClick={() => setPopUp('delete')}
          className={`${iconButton} text-ink-muted hover:text-danger-500`}
        >
          <Trash2 aria-hidden="true" size={20} strokeWidth={2} />
        </button>
      </header>

      <AddForm label="Add an item" buttonLabel="Add item" onAdd={(name) => addItem(list.id, name)} />

      {list.items.length > 0 && (
        <ul className={`flex flex-col p-2 ${cardClass}`}>
          {list.items.map((item) => (
            <li key={item.id} className="flex items-center gap-1">
              {/* ListItemRow (component canon): 44px target, 24px checkbox */}
              <button
                type="button"
                role="checkbox"
                aria-checked={item.checked}
                onClick={() => toggleItem(list.id, item.id)}
                className="flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-xl px-2 py-1.5 text-left transition-colors hover:bg-surface-muted active:scale-[0.98]"
              >
                <span
                  aria-hidden="true"
                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md border-2 transition-colors ${
                    item.checked
                      ? 'border-brand-700 bg-brand-700 text-on-brand'
                      : 'border-outline bg-surface'
                  }`}
                >
                  {item.checked && <Check size={16} strokeWidth={3} />}
                </span>
                <span
                  className={`min-w-0 break-words ${item.checked ? 'text-ink-muted line-through' : 'text-ink'}`}
                >
                  {item.name}
                </span>
              </button>
              <button
                type="button"
                aria-label={`Remove ${item.name}`}
                onClick={() => removeItem(list.id, item.id)}
                className={`${iconButton} text-ink-muted hover:text-danger-500`}
              >
                <X aria-hidden="true" size={20} strokeWidth={2} />
              </button>
            </li>
          ))}
        </ul>
      )}

      {popUp === 'rename' && (
        <Dialog labelledBy="rename-title" onClose={close}>
          <form
            onSubmit={(event) => {
              event.preventDefault()
              renameList(list.id, newName)
              close()
            }}
          >
            <h2 id="rename-title" className="text-lg font-bold">
              <label htmlFor="rename">Rename this list</label>
            </h2>
            <input
              id="rename"
              data-autofocus
              type="text"
              required
              autoComplete="off"
              maxLength={MAX_NAME_LENGTH}
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              className={`mt-3 ${fieldClass}`}
            />
            <div className="mt-4 flex flex-col gap-2">
              <button type="submit" disabled={!newName.trim()} className={primaryButton}>
                Save name
              </button>
              <button type="button" onClick={close} className={secondaryButton}>
                Cancel
              </button>
            </div>
          </form>
        </Dialog>
      )}

      {popUp === 'delete' && (
        <Dialog labelledBy="delete-title" onClose={close}>
          <h2 id="delete-title" className="text-lg font-bold break-words">
            Delete &ldquo;{list.name}&rdquo;?
          </h2>
          <p className="mt-1 text-sm text-ink-muted">
            The list and everything on it goes. You can&apos;t undo this.
          </p>
          <div className="mt-4 flex flex-col gap-2">
            <button
              type="button"
              className={dangerButton}
              onClick={() => {
                removeList(list.id)
                void navigate({ to: '/lists', search: {}, replace: true })
              }}
            >
              Delete list
            </button>
            <button type="button" data-autofocus onClick={close} className={secondaryButton}>
              Keep list
            </button>
          </div>
        </Dialog>
      )}
    </div>
  )
}
