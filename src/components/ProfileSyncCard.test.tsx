import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ProfileSyncCard } from './ProfileSyncCard'
import { useDietaryProfileStore } from '../stores/dietary-profile'
import { useProfileSyncStore, type ProfileSyncStatus } from '../lib/profile-sync'

const mocks = vi.hoisted(() => ({ from: vi.fn() }))
vi.mock('../lib/supabase', () => ({ supabase: { from: mocks.from }, isSupabaseConfigured: true }))

function show(status: ProfileSyncStatus) {
  useProfileSyncStore.setState({
    status,
    userId: status === 'signed-out' ? null : 'user-1',
    notice: null,
  })
  return render(<ProfileSyncCard />)
}

beforeEach(() => {
  vi.clearAllMocks()
  useDietaryProfileStore.getState().reset()
})

describe('ProfileSyncCard', () => {
  it('shows nothing to someone who has never signed in', () => {
    const { container } = show('signed-out')
    expect(container).toBeEmptyDOMElement()
  })

  it('explains what is stored before asking, and sends nothing until agreed', () => {
    show('off')
    expect(screen.getByText(/this is health information/i)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /privacy policy/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /i agree/i })).toBeEnabled()
    expect(mocks.from).not.toHaveBeenCalled()
  })

  it('will not save a profile that failed to load until it is reviewed', async () => {
    useDietaryProfileStore.setState({ hydration: 'failed' })
    show('off')
    expect(screen.getByRole('button', { name: /i agree/i })).toBeDisabled()
    await userEvent.click(screen.getByRole('button', { name: /my profile is correct/i }))
    expect(screen.getByRole('button', { name: /i agree/i })).toBeEnabled()
  })

  it('does not claim "saved" while an edit is waiting', () => {
    useDietaryProfileStore.setState({
      sync: { ownerId: 'user-1', dirty: true, baseUpdatedAt: 'x' },
    })
    show('saved')
    expect(screen.queryByText('Saved to your account')).not.toBeInTheDocument()
    expect(screen.getByText('Saving…')).toBeInTheDocument()
  })

  it('asks before deleting the account copy', async () => {
    useDietaryProfileStore.setState({
      sync: { ownerId: 'user-1', dirty: false, baseUpdatedAt: 'x' },
    })
    show('saved')
    await userEvent.click(screen.getByRole('button', { name: /stop saving/i }))
    expect(screen.getByRole('button', { name: /delete account copy/i })).toBeInTheDocument()
    expect(mocks.from).not.toHaveBeenCalled()
  })

  it('lets a signed-out user clear the phone, after confirming', async () => {
    useDietaryProfileStore.setState({
      allergies: [{ tag: 'en:milk', severity: 'severe' }],
      sync: { ownerId: 'user-1', dirty: false, baseUpdatedAt: 'x' },
    })
    show('signed-out')
    await userEvent.click(screen.getByRole('button', { name: /remove it from this phone/i }))
    expect(useDietaryProfileStore.getState().allergies).toHaveLength(1)
    await userEvent.click(screen.getByRole('button', { name: /^remove from this phone$/i }))
    expect(useDietaryProfileStore.getState().allergies).toHaveLength(0)
  })
})
