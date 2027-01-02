import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router'
import { Announcer } from './Announcer'
import { ProductVerdictScreen } from './ProductVerdictScreen'
import { useDietaryProfileStore } from '../stores/dietary-profile'
import { usePhoneScansStore } from '../stores/phone-scans'
import { useProfileSyncStore, type ProfileSyncStatus } from '../lib/profile-sync'
import { OFF_NOT_FOUND, OFF_NUTELLA } from '../lib/off/__fixtures__/off-fixtures'
import type { ProductRow } from '../lib/off'

const mocks = vi.hoisted(() => ({
  maybeSingle: vi.fn(),
  invoke: vi.fn(),
  getSession: vi.fn(),
  onAuthStateChange: vi.fn(),
  insert: vi.fn(),
}))

vi.mock('../lib/supabase', () => ({
  supabase: {
    from: (table: string) =>
      table === 'scan_history'
        ? { insert: mocks.insert }
        : {
            select: () => ({
              eq: () => ({ maybeSingle: mocks.maybeSingle }),
            }),
          },
    functions: { invoke: mocks.invoke },
    auth: {
      getSession: mocks.getSession,
      onAuthStateChange: mocks.onAuthStateChange,
    },
  },
  isSupabaseConfigured: true,
}))

const fetchMock = vi.fn()

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function staleRow(): ProductRow {
  return {
    id: 'a2c1e1de-0000-4000-8000-000000000001',
    barcode: '3017620422003',
    name: 'Nutella (cached)',
    brand: 'Ferrero',
    categories: ['spreads'],
    ingredients_raw: 'Sugar, palm oil, hazelnuts 13%, skimmed milk powder 8.7%.',
    nutriments: { 'sugars_100g': 56.3, 'energy-kcal_100g': 539 },
    nova_group: 4,
    allergen_tags: ['en:milk', 'en:nuts', 'en:soybeans'],
    off_last_fetched_at: new Date(Date.now() - 45 * 24 * 60 * 60 * 1000).toISOString(),
    data_source: 'openfoodfacts',
    created_at: '2026-05-01T00:00:00.000Z',
    updated_at: '2026-05-01T00:00:00.000Z',
  }
}

function renderVerdict(barcode: string) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  })
  const rootRoute = createRootRoute()
  const indexRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/',
    component: () => <ProductVerdictScreen barcode={barcode} />,
  })
  const scanRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/scan',
    component: () => null,
  })
  const profileRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/profile',
    component: () => null,
  })
  const router = createRouter({
    routeTree: rootRoute.addChildren([indexRoute, scanRoute, profileRoute]),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  })
  return render(
    <QueryClientProvider client={queryClient}>
      <Announcer />
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
}

const banner = () => screen.findByRole('region', { name: 'Verdict' })

describe('ProductVerdictScreen', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubGlobal('fetch', fetchMock)
    useDietaryProfileStore.getState().reset()
    usePhoneScansStore.getState().clearScans()
    useProfileSyncStore.setState({ status: 'signed-out', userId: null, confirmedFor: null })
    // Default: no cache row, signed out, cache write succeeds.
    mocks.maybeSingle.mockResolvedValue({ data: null, error: null })
    mocks.invoke.mockResolvedValue({ data: { ok: true }, error: null })
    mocks.getSession.mockResolvedValue({ data: { session: null } })
    mocks.onAuthStateChange.mockReturnValue({
      data: { subscription: { unsubscribe: vi.fn() } },
    })
    mocks.insert.mockResolvedValue({ error: null })
    fetchMock.mockResolvedValue(jsonResponse(OFF_NUTELLA))
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('renders the full verdict screen from live OFF data', async () => {
    renderVerdict('3017620422003')

    expect(await screen.findByRole('heading', { name: 'Nutella' })).toBeInTheDocument()
    // No allergies set: never Safe
    expect(await banner()).toHaveTextContent(/not checked/i)
    expect(screen.queryByText(/safe for you/i)).not.toBeInTheDocument()
    // Score ring computed by the deterministic engine (value not hard-coded here)
    expect(
      screen.getByRole('img', { name: /health score \d+ out of 100, grade [a-e]/i }),
    ).toBeInTheDocument()
    // Category breakdown from the scoring engine
    expect(screen.getByRole('progressbar', { name: /nutrition score/i })).toBeInTheDocument()
    // NOVA line from real data
    expect(screen.getByText('NOVA 4 — ultra-processed food')).toBeInTheDocument()
    // Real nutrition table row
    expect(screen.getByText('Sugars')).toBeInTheDocument()
    // Attribution + disclaimer
    expect(screen.getByText(/open food facts/i)).toBeInTheDocument()
    expect(screen.getByText(/informational only, not medical advice/i)).toBeInTheDocument()
  })

  it('shows a loading skeleton (with reserved layout) while the lookup is pending', async () => {
    let resolveFetch: (value: Response) => void = () => {}
    fetchMock.mockImplementation(
      () =>
        new Promise<Response>((resolve) => {
          resolveFetch = resolve
        }),
    )
    renderVerdict('3017620422003')

    expect(await screen.findByText('Looking up this product…', { selector: 'p' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Nutella' })).not.toBeInTheDocument()

    resolveFetch(jsonResponse(OFF_NUTELLA))
    expect(await screen.findByRole('heading', { name: 'Nutella' })).toBeInTheDocument()
  })

  it('flips the banner to Avoid with the triggering rule when a milk allergy is set', async () => {
    useDietaryProfileStore.setState({
      allergies: [{ tag: 'en:milk', severity: 'severe' }],
      intolerances: [],
      dietPatterns: [],
      customAvoid: [],
    })
    renderVerdict('3017620422003')

    expect(await banner()).toHaveTextContent(/avoid/i)
    expect(await banner()).toHaveTextContent('Contains milk — your allergy')
  })

  it('names the allergen beside the ingredient, with nothing to tap', async () => {
    renderVerdict('3017620422003')
    const row = (await screen.findByText(/skimmed milk powder/i)).closest('li')
    expect(row).toHaveTextContent(/contains milk/i)
    expect(screen.queryByRole('button', { name: /skimmed milk powder/i })).not.toBeInTheDocument()
    expect(screen.queryByText(/coming soon/i)).not.toBeInTheDocument()
  })

  it('judges drinks by drink limits, per 100ml', async () => {
    const cola = {
      ...OFF_NUTELLA,
      product: {
        ...OFF_NUTELLA.product,
        categories_tags: ['en:beverages', 'en:sodas'],
        nutriments: { 'energy-kcal_100g': 42, sugars_100g: 10.6, salt_100g: 0, fat_100g: 0, 'saturated-fat_100g': 0 },
      },
    }
    fetchMock.mockResolvedValue(jsonResponse(cola))
    renderVerdict('3017620422003')
    expect(await screen.findByRole('heading', { name: 'Nutrition per 100ml' })).toBeInTheDocument()
    expect(screen.getByText('Sugars').closest('li')).toHaveTextContent('10.6gHigh')
    expect(screen.getByText('High sugar')).toBeInTheDocument()
  })

  it('keeps the scan on the phone when signed out, or when the account refuses it', async () => {
    renderVerdict('3017620422003')
    await banner()
    await waitFor(() => expect(usePhoneScansStore.getState().scans).toHaveLength(1))
    expect(mocks.insert).not.toHaveBeenCalled()

    cleanup()
    usePhoneScansStore.getState().clearScans()
    fetchMock.mockResolvedValue(jsonResponse(OFF_NUTELLA))
    mocks.getSession.mockResolvedValue({ data: { session: { user: { id: 'user-1' } } } })
    mocks.insert.mockResolvedValue({ error: { message: 'down' } })
    useProfileSyncStore.setState({ status: 'saved', userId: 'user-1', confirmedFor: 'user-1' })
    renderVerdict('3017620422003')
    await waitFor(() => expect(usePhoneScansStore.getState().scans).toHaveLength(1))
    expect(mocks.insert).toHaveBeenCalledOnce()
  })

  it('shows a friendly not-found state for an unknown barcode', async () => {
    fetchMock.mockResolvedValue(jsonResponse(OFF_NOT_FOUND, 404))
    renderVerdict('0000000000000')

    expect(await screen.findByText(/we don't know this product yet/i)).toBeInTheDocument()
    expect(screen.getByText(/we haven't checked this product/i)).toBeInTheDocument()
    expect(screen.queryByText(/coming soon/i)).not.toBeInTheDocument()
  })

  it('shows the error state with a retry button when OFF is unreachable', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'))
    renderVerdict('3017620422003')

    expect(
      await screen.findByRole('heading', { name: /couldn't look up this product/i }, { timeout: 5000 }),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /retry/i })).toBeInTheDocument()
  }, 10_000)

  it('serves a stale saved copy, and says so, when OFF is down', async () => {
    mocks.maybeSingle.mockResolvedValue({ data: staleRow(), error: null })
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'))
    renderVerdict('3017620422003')

    expect(
      await screen.findByRole('heading', { name: 'Nutella (cached)' }, { timeout: 5000 }),
    ).toBeInTheDocument()
    expect(screen.getByText(/showing a saved copy/i)).toBeInTheDocument()
  }, 10_000)

  describe('when the dietary profile may be incomplete', () => {
    const SESSION = { data: { session: { user: { id: 'user-1', email: 'a@b.test' } } } }

    function signedIn(status: ProfileSyncStatus, confirmedFor: string | null) {
      mocks.getSession.mockResolvedValue(SESSION)
      useProfileSyncStore.setState({ status, userId: 'user-1', confirmedFor })
    }

    it('never says Safe when the stored profile could not be read', async () => {
      useDietaryProfileStore.setState({ hydration: 'failed' })
      renderVerdict('3017620422003')
      expect(await screen.findByRole('alert')).toHaveTextContent(/couldn't load your dietary profile/i)
      expect(screen.queryByText(/safe for you/i)).not.toBeInTheDocument()
      expect(await banner()).toHaveTextContent(/could not check this against your allergies/i)
    })

    it('never says Safe on a new phone that could not reach the account', async () => {
      signedIn('error', null)
      renderVerdict('3017620422003')
      expect(await screen.findByRole('alert')).toHaveTextContent(/saved allergies/i)
      expect(screen.queryByText(/safe for you/i)).not.toBeInTheDocument()
    })

    it('keeps a known Avoid while the account is unreachable', async () => {
      signedIn('error', null)
      useDietaryProfileStore.setState({ allergies: [{ tag: 'en:milk', severity: 'severe' }] })
      renderVerdict('3017620422003')
      expect(await screen.findByText('Contains milk — your allergy')).toBeInTheDocument()
    })

    it('does not nag when offline with the user\'s own profile on the phone', async () => {
      signedIn('error', null)
      useDietaryProfileStore.setState({
        allergies: [{ tag: 'en:fish', severity: 'moderate' }],
        sync: { ownerId: 'user-1', dirty: false, baseUpdatedAt: 'x' },
      })
      renderVerdict('3017620422003')
      expect(await banner()).not.toHaveTextContent(/could not check this against/i)
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    })

    it('does not write history until the saved profile has been checked', async () => {
      signedIn('checking', null)
      renderVerdict('3017620422003')
      await screen.findByRole('heading', { name: 'Nutella' })
      expect(mocks.insert).not.toHaveBeenCalled()

      useDietaryProfileStore.setState({ allergies: [{ tag: 'en:milk', severity: 'severe' }] })
      useProfileSyncStore.setState({ status: 'saved', confirmedFor: 'user-1' })
      await waitFor(() => expect(mocks.insert).toHaveBeenCalledTimes(1))
      expect(mocks.insert.mock.calls[0][0]).toMatchObject({ verdict: 'avoid' })
    })

    it('records the scan without a verdict when allergies are unknown', async () => {
      signedIn('error', null)
      renderVerdict('3017620422003')
      await waitFor(() => expect(mocks.insert).toHaveBeenCalledTimes(1))
      expect(mocks.insert.mock.calls[0][0]).toMatchObject({ verdict: null })
    })
  })

  describe('when no allergies are set', () => {
    it('offers both answers, and remembers "I have none"', async () => {
      const user = userEvent.setup()
      renderVerdict('3017620422003')
      const region = within(await banner())
      expect(region.getByRole('link', { name: 'Add my allergies' })).toHaveAttribute('href', '/profile')

      await user.click(region.getByRole('button', { name: 'I have none' }))
      expect(await banner()).toHaveTextContent(/you told us you have no allergies/i)
      expect(screen.queryByRole('button', { name: 'I have none' })).not.toBeInTheDocument()
      expect(screen.queryByText(/safe for you/i)).not.toBeInTheDocument()
    })

    it('does not ask, or say "no allergies", when the profile could not be read', async () => {
      useDietaryProfileStore.setState({ hydration: 'failed' })
      renderVerdict('3017620422003')
      expect(await banner()).toHaveTextContent(/could not check this against your allergies/i)
      expect(screen.queryByRole('button', { name: 'I have none' })).not.toBeInTheDocument()
    })

    it('saves the scan without a verdict', async () => {
      mocks.getSession.mockResolvedValue({ data: { session: { user: { id: 'user-1', email: 'a@b.test' } } } })
      useProfileSyncStore.setState({ status: 'saved', userId: 'user-1', confirmedFor: 'user-1' })
      renderVerdict('3017620422003')
      await waitFor(() => expect(mocks.insert).toHaveBeenCalledTimes(1))
      expect(mocks.insert.mock.calls[0][0]).toMatchObject({ verdict: null })
    })
  })

  describe('the warning itself', () => {
    it('names every allergy, and tells a screen reader the same', async () => {
      useDietaryProfileStore.setState({
        allergies: [
          { tag: 'en:milk', severity: 'moderate' },
          { tag: 'en:nuts', severity: 'severe' },
        ],
      })
      renderVerdict('3017620422003')
      const items = within(await banner()).getAllByRole('listitem')
      expect(items[0]).toHaveTextContent('Contains tree nuts')
      expect(items[1]).toHaveTextContent('Contains milk')
      await waitFor(() =>
        expect(screen.getByRole('status')).toHaveTextContent(/Nutella.*Avoid.*tree nuts.*milk/),
      )
    })

    it('uses one live region that was there before the verdict', async () => {
      renderVerdict('3017620422003')
      const region = screen.getByRole('status')
      await banner()
      expect(screen.getByRole('status')).toBe(region)
    })

    it('tells you to check the label when it is Caution', async () => {
      useDietaryProfileStore.setState({ hydration: 'failed' })
      renderVerdict('3017620422003')
      expect(await banner()).toHaveTextContent(/always check the label/i)
    })
  })

  describe('how old the record is', () => {
    const withDate = (iso: string) => ({
      ...OFF_NUTELLA,
      product: { ...OFF_NUTELLA.product, last_modified_t: Date.parse(iso) / 1000 },
    })

    it('shows when the record last changed, and warns when that is over a year ago', async () => {
      fetchMock.mockResolvedValue(jsonResponse(withDate('2020-03-04T12:00:00Z')))
      renderVerdict('3017620422003')
      expect(await banner()).toHaveTextContent(/last updated on .*2020.*recipe may have changed/i)
      expect(screen.getByText(/they last changed this record on .*2020/i)).toBeInTheDocument()
    })

    it('admits it when a saved copy has no date', async () => {
      mocks.maybeSingle.mockResolvedValue({ data: staleRow(), error: null })
      fetchMock.mockRejectedValue(new TypeError('Failed to fetch'))
      renderVerdict('3017620422003')
      expect(
        await screen.findByText(/we don't know when they last changed this record/i, undefined, { timeout: 5000 }),
      ).toBeInTheDocument()
    }, 10_000)
  })

  describe('bad signal', () => {
    it('says it has not checked the product when the phone is offline', async () => {
      vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
      mocks.maybeSingle.mockRejectedValue(new TypeError('Failed to fetch'))
      fetchMock.mockRejectedValue(new TypeError('Failed to fetch'))
      renderVerdict('3017620422003')
      expect(
        await screen.findByRole('heading', { name: "You're offline" }, { timeout: 5000 }),
      ).toBeInTheDocument()
      expect(screen.getByText(/we haven't checked this product/i)).toBeInTheDocument()
      expect(screen.getByRole('button', { name: /retry/i })).toBeInTheDocument()
    }, 10_000)

    it('says it is still looking when the answer is slow', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true })
      fetchMock.mockImplementation(() => new Promise<Response>(() => {}))
      renderVerdict('3017620422003')
      await screen.findByText('Looking up this product…', { selector: 'p' })
      await act(() => vi.advanceTimersByTimeAsync(4_100))
      expect(screen.getByText(/still looking/i, { selector: 'p' })).toBeInTheDocument()
    })
  })
})
