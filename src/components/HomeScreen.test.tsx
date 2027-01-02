import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { HomeScreen } from './HomeScreen'
import { useProfileSyncStore } from '../lib/profile-sync'
import { useDietaryProfileStore } from '../stores/dietary-profile'
import { usePhoneScansStore } from '../stores/phone-scans'

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  onAuthStateChange: vi.fn(),
  signOut: vi.fn(),
  limit: vi.fn(),
  products: vi.fn(),
}))

vi.mock('../lib/supabase', () => ({
  supabase: {
    auth: {
      getSession: mocks.getSession,
      onAuthStateChange: mocks.onAuthStateChange,
      signOut: mocks.signOut,
    },
    from: () => ({
      select: () => ({
        eq: () => ({
          order: () => ({ limit: mocks.limit }),
        }),
        in: mocks.products,
      }),
    }),
  },
  isSupabaseConfigured: true,
}))

const SNICKERS = {
  id: 'p-1',
  barcode: '5000159407236',
  name: 'Snickers',
  brand: 'Mars',
  categories: [],
  ingredients_raw: 'Sugar, glucose syrup, peanuts, skimmed milk powder',
  nutriments: {},
  nova_group: null,
  allergen_tags: ['en:milk', 'en:peanuts'],
  off_last_fetched_at: null,
  data_source: 'openfoodfacts',
  created_at: '2026-01-01',
  updated_at: '2026-01-01',
}

function renderHome() {
  const rootRoute = createRootRoute()
  const indexRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/',
    component: HomeScreen,
  })
  const stubRoutes = ['/sign-in', '/scan', '/history', '/lists', '/profile', '/product/$barcode'].map(
    (path) =>
      createRoute({
        getParentRoute: () => rootRoute,
        path,
        component: () => null,
      }),
  )
  const router = createRouter({
    routeTree: rootRoute.addChildren([indexRoute, ...stubRoutes]),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  })
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  })
  return render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
}

describe('HomeScreen', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    window.localStorage.clear()
    useDietaryProfileStore.getState().reset()
    usePhoneScansStore.getState().clearScans()
    useProfileSyncStore.setState({ status: 'signed-out', userId: null, confirmedFor: null })
    mocks.getSession.mockResolvedValue({ data: { session: null } })
    mocks.onAuthStateChange.mockReturnValue({
      data: { subscription: { unsubscribe: vi.fn() } },
    })
    mocks.limit.mockResolvedValue({ data: [], error: null })
    mocks.products.mockResolvedValue({ data: [], error: null })
  })

  it('shows the signed-out welcome state with a sign-in link', async () => {
    renderHome()
    expect(await screen.findByText(/welcome to foodbuddy/i)).toBeInTheDocument()
    const signInLink = screen.getByRole('link', { name: /sign in/i })
    expect(signInLink).toHaveAttribute('href', '/sign-in')
  })

  it('shows the signed-in state with the user email and a sign-out button', async () => {
    mocks.getSession.mockResolvedValue({
      data: { session: { user: { email: 'buddy@example.com' } } },
    })
    renderHome()
    expect(
      (await screen.findAllByText(/buddy@example\.com/i)).length,
    ).toBeGreaterThan(0)
    expect(
      screen.getByRole('button', { name: /sign out/i }),
    ).toBeInTheDocument()
  })

  it('shows the scan CTA, and no made-up scans, while signed out', async () => {
    renderHome()
    const scanLink = await screen.findByRole('link', { name: /scan a product/i })
    expect(scanLink).toHaveAttribute('href', '/scan')
    expect(await screen.findByText(/no scans yet/i)).toBeInTheDocument()
    expect(screen.queryByText('Nutella')).not.toBeInTheDocument()
  })

  it('says it could not load, never "No scans yet", when the account is unreachable', async () => {
    mocks.getSession.mockResolvedValue({
      data: { session: { user: { id: 'user-1', email: 'buddy@example.com' } } },
    })
    mocks.limit.mockResolvedValue({ data: null, error: { message: 'down' } })
    renderHome()
    expect(await screen.findByRole('alert')).toHaveTextContent(/couldn't load/i)
    expect(screen.queryByText(/no scans yet/i)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
  })

  it('shows real scan history rows when signed in', async () => {
    mocks.getSession.mockResolvedValue({
      data: { session: { user: { id: 'user-1', email: 'buddy@example.com' } } },
    })
    mocks.limit.mockResolvedValue({
      data: [
        {
          id: 'scan-1',
          barcode: '5000159407236',
          scanned_at: new Date().toISOString(),
          verdict: 'caution',
          score: 31,
        },
      ],
      error: null,
    })
    mocks.products.mockResolvedValue({ data: [SNICKERS], error: null })
    renderHome()

    expect(await screen.findByText('Snickers')).toBeInTheDocument()
    // Score and grade band are split across nested elements
    expect(screen.getByText('31')).toBeInTheDocument()
    expect(screen.getByText(/·\s*D/)).toBeInTheDocument()
    expect(screen.queryByText(/sample data/i)).not.toBeInTheDocument()
    // Mock catalog entries must NOT leak into the signed-in view
    expect(screen.queryByText('Nutella')).not.toBeInTheDocument()
  })

  it('shows an empty-state hint when signed in with no scans yet', async () => {
    mocks.getSession.mockResolvedValue({
      data: { session: { user: { id: 'user-1', email: 'buddy@example.com' } } },
    })
    renderHome()

    expect(await screen.findByText(/no scans yet/i)).toBeInTheDocument()
    expect(screen.queryByText('Nutella')).not.toBeInTheDocument()
  })

  it('does not cover the screen with an analytics request', async () => {
    renderHome()
    await screen.findByRole('link', { name: /sign in/i })
    expect(screen.queryByRole('region', { name: /analytics/i })).not.toBeInTheDocument()
  })

  describe('past scans are checked again', () => {
    beforeEach(() => {
      mocks.getSession.mockResolvedValue({
        data: { session: { user: { id: 'user-1', email: 'buddy@example.com' } } },
      })
      useProfileSyncStore.setState({ status: 'saved', userId: 'user-1', confirmedFor: 'user-1' })
      // Saved as Safe, before the milk allergy was added.
      mocks.limit.mockResolvedValue({
        data: [
          { id: 's-1', barcode: SNICKERS.barcode, scanned_at: new Date().toISOString(), verdict: 'safe', score: 31 },
        ],
        error: null,
      })
      mocks.products.mockResolvedValue({ data: [SNICKERS], error: null })
    })

    it('an old Safe becomes Avoid once the allergy is added', async () => {
      useDietaryProfileStore.setState({ allergies: [{ tag: 'en:milk', severity: 'moderate' }] })
      renderHome()
      await screen.findByText('Snickers')
      expect(screen.getByText('Avoid')).toBeInTheDocument()
      expect(screen.queryByText(/^safe/i)).not.toBeInTheDocument()
    })

    it('an old Safe is "Not checked" when there are no allergies or no product', async () => {
      mocks.products.mockResolvedValue({ data: [], error: null })
      useDietaryProfileStore.setState({ allergies: [{ tag: 'en:milk', severity: 'moderate' }] })
      renderHome()
      expect(await screen.findByText('Barcode 5000159407236')).toBeInTheDocument()
      expect(screen.getByText('Not checked')).toBeInTheDocument()
    })
  })

  describe('asking about allergies', () => {
    const question = /do you have any food allergies/i

    it('asks before the first scan, and nothing on screen says Safe', async () => {
      renderHome()
      expect(await screen.findByRole('heading', { name: question })).toBeInTheDocument()
      expect(screen.getByRole('link', { name: 'Add my allergies' })).toHaveAttribute('href', '/profile')
      expect(screen.queryByText(/^safe/i)).not.toBeInTheDocument()
    })

    it('goes away after "I have none"', async () => {
      const user = userEvent.setup()
      renderHome()
      await user.click(await screen.findByRole('button', { name: 'I have none' }))
      expect(screen.queryByRole('heading', { name: question })).not.toBeInTheDocument()
      expect(useDietaryProfileStore.getState().noAllergies).toBe(true)
    })

    it('does not ask while the saved profile is unknown', async () => {
      useDietaryProfileStore.setState({ hydration: 'failed' })
      renderHome()
      expect(await screen.findByRole('link', { name: /scan a product/i })).toBeInTheDocument()
      expect(screen.queryByRole('heading', { name: question })).not.toBeInTheDocument()
    })
  })
})
