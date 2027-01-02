/** Whole-app tests: the real screens, moving between them. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryHistory, createRouter, RouterProvider } from '@tanstack/react-router'
import { normalizeOffProduct, offProductSchema } from './lib/off/normalize'
import { OFF_NUTELLA } from './lib/off/__fixtures__/off-fixtures'
import { routeTree } from './routeTree.gen'
import { useAuthLinkError } from './lib/auth-links'
import { useProfileSyncStore } from './lib/profile-sync'
import { useDietaryProfileStore } from './stores/dietary-profile'
import { useListsStore } from './stores/lists'
import { usePhoneScansStore } from './stores/phone-scans'

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  signIn: vi.fn(),
  signUp: vi.fn(),
  reset: vi.fn(),
  updateUser: vi.fn(),
  limit: vi.fn(),
}))

vi.mock('./lib/supabase', () => ({
  supabase: {
    auth: {
      getSession: mocks.getSession,
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
      signInWithPassword: mocks.signIn,
      signUp: mocks.signUp,
      resetPasswordForEmail: mocks.reset,
      updateUser: mocks.updateUser,
    },
    functions: { invoke: async () => ({ error: null }) },
    from: () => ({
      select: () => ({
        eq: () => ({ order: () => ({ limit: mocks.limit }), maybeSingle: async () => ({ data: null, error: null }) }),
        in: async () => ({ data: [], error: null }),
      }),
    }),
  },
  isSupabaseConfigured: true,
}))

const nutella = normalizeOffProduct('3017620422003', offProductSchema.parse(OFF_NUTELLA.product), '2027-01-01T10:00:00Z')
const SIGNED_IN = { data: { session: { user: { id: 'user-1', email: 'buddy@example.com' } } } }

function open(...paths: string[]) {
  const router = createRouter({ routeTree, history: createMemoryHistory({ initialEntries: paths }) })
  render(<RouterProvider router={router} />)
  return { router, user: userEvent.setup() }
}

beforeEach(() => {
  vi.clearAllMocks()
  useDietaryProfileStore.getState().reset()
  usePhoneScansStore.getState().clearScans()
  useListsStore.getState().clearLists()
  useAuthLinkError.setState({ message: null })
  useProfileSyncStore.setState({ status: 'signed-out', userId: null, confirmedFor: null })
  mocks.getSession.mockResolvedValue({ data: { session: null } })
  mocks.limit.mockResolvedValue({ data: [], error: null })
  window.scrollTo = vi.fn()
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(OFF_NUTELLA), { status: 200 })))
})

describe('scan screen', () => {
  it('explains a wrong barcode and stays put', async () => {
    const { router, user } = open('/scan')
    const field = await screen.findByRole('textbox', { name: /numbers under the barcode/i })
    await user.click(screen.getByRole('button', { name: 'Look up barcode' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Type the numbers')
    await user.type(field, '3017620422004')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Look up barcode' }))
    expect(screen.getByRole('alert')).toHaveTextContent('looks wrong')
    expect(field).toHaveFocus()
    expect(field).toBeInvalid()
    expect(router.state.location.pathname).toBe('/scan')
  })

  it('opens the product, and Back skips the scanner', async () => {
    const { router, user } = open('/history')
    await screen.findByRole('heading', { level: 1, name: 'History' })
    await user.click(screen.getAllByRole('link', { name: 'Scan a product' })[0])
    await user.type(await screen.findByRole('textbox'), '3017620422003{Enter}')
    await screen.findByRole('region', { name: 'Verdict' })
    expect(document.title).toBe('Nutella · FoodBuddy')
    await user.click(screen.getByRole('button', { name: 'Back' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/history'))
    // Scanned while signed out, so it is kept here.
    expect(await screen.findByText('Nutella')).toBeInTheDocument()
  })
})

describe('history', () => {
  it('starts empty, with no samples', async () => {
    open('/history')
    expect(await screen.findByRole('heading', { name: 'No scans yet' })).toBeInTheDocument()
    expect(screen.queryByText(/sample/i)).not.toBeInTheDocument()
  })

  it('checks phone scans against the profile as it is now, and can clear them', async () => {
    usePhoneScansStore.getState().addScan(nutella, 30)
    useDietaryProfileStore.getState().toggleAllergy('en:milk')
    const { user } = open('/history')
    expect(await screen.findByText('Avoid')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Clear scans on this phone' }))
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByRole('button', { name: 'Keep them' })).toHaveFocus()
    await user.click(within(dialog).getByRole('button', { name: 'Clear scans' }))
    expect(await screen.findByRole('heading', { name: 'No scans yet' })).toBeInTheDocument()
  })

  it('never looks empty when the account could not be reached', async () => {
    mocks.getSession.mockResolvedValue(SIGNED_IN)
    mocks.limit.mockResolvedValue({ data: null, error: { message: 'down' } })
    usePhoneScansStore.getState().addScan(nutella, 30)
    open('/history')
    expect(await screen.findByRole('alert', {}, { timeout: 5000 })).toHaveTextContent("couldn't load the scans in your account")
    expect(screen.getByText('Nutella')).toBeInTheDocument()
    expect(screen.queryByText('No scans yet')).not.toBeInTheDocument()
  })
})

describe('lists', () => {
  it('makes, fills, renames and deletes a list', async () => {
    const { router, user } = open('/lists')
    await user.type(await screen.findByRole('textbox', { name: 'New list' }), 'Weekly shop{Enter}')
    await user.type(await screen.findByRole('textbox', { name: 'Add an item' }), 'Oat milk{Enter}')
    await user.click(screen.getByRole('checkbox', { name: 'Oat milk' }))
    expect(screen.getByText('All done')).toBeInTheDocument()

    const rename = screen.getByRole('button', { name: 'Rename list' })
    await user.click(rename)
    const box = screen.getByRole('textbox', { name: 'Rename this list' })
    expect(box).toHaveFocus()
    await user.clear(box)
    await user.type(box, 'Saturday{Enter}')
    expect(screen.getByRole('heading', { level: 1, name: 'Saturday' })).toBeInTheDocument()
    expect(rename).toHaveFocus()

    router.history.back()
    expect(await screen.findByRole('link', { name: /Saturday/ })).toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: /Saturday/ }))
    await user.click(await screen.findByRole('button', { name: 'Delete list' }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete list' }))
    expect(await screen.findByRole('heading', { name: 'No lists yet' })).toBeInTheDocument()
  })
})

describe('signing in', () => {
  it('shows the password rule and a clear error', async () => {
    mocks.signIn.mockResolvedValue({ error: { code: 'invalid_credentials', message: 'Invalid login credentials' } })
    const { user } = open('/sign-in')
    await user.type(await screen.findByLabelText('Email'), 'a@example.com')
    await user.type(screen.getByLabelText('Password'), 'wrong')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByRole('alert')).toHaveTextContent("don't match")
    await user.click(screen.getByRole('button', { name: /create an account/i }))
    expect(screen.getByLabelText('Password')).toHaveAccessibleDescription('At least 8 characters.')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('sends a reset link without saying if the account exists', async () => {
    mocks.reset.mockResolvedValue({ error: null })
    const { user } = open('/sign-in')
    await user.click(await screen.findByRole('button', { name: 'Forgot your password?' }))
    await user.type(screen.getByLabelText('Email'), 'a@example.com')
    await user.click(screen.getByRole('button', { name: 'Send the link' }))
    expect(await screen.findByText(/^If there's an account/)).toBeInTheDocument()
    expect(mocks.reset).toHaveBeenCalledWith('a@example.com', { redirectTo: `${window.location.origin}/reset-password` })
  })

  it('saves a new password from a reset link, and explains an expired one', async () => {
    mocks.getSession.mockResolvedValue(SIGNED_IN)
    mocks.updateUser.mockResolvedValue({ error: null })
    const { router, user } = open('/reset-password')
    await user.type(await screen.findByLabelText('New password'), 'a-long-password')
    await user.click(screen.getByRole('button', { name: 'Save new password' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/'))
    expect(mocks.updateUser).toHaveBeenCalledWith({ password: 'a-long-password' })
  })

  it('explains an expired reset link', async () => {
    open('/reset-password')
    expect(await screen.findByRole('heading', { name: 'That link has expired' })).toBeInTheDocument()
  })
})
