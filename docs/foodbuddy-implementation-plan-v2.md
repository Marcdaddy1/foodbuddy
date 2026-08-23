# FoodBuddy — Project Implementation Plan v2.0

**Status:** Modernized — July 2026
**Replaces:** FoodInsight App.txt (original 8-phase PWA plan)
**Companion docs:** FoodBuddy-PRD-v2.md, FoodBuddy-Modernization-Report.md

---

## 0. Headline Changes vs Original Plan

1. **PWA-only → Capacitor 8 native apps (iOS + Android) + web PWA from one React codebase.** Rationale: iOS PWAs cannot do background sync at all, push requires manual home-screen install and is unavailable in the EU; store distribution is where scanner-app users are; the entire existing React/Vite/Supabase plan carries over ~95% intact. Chosen over Expo/React Native because the plan, skills, and code direction are already web-stack; Capacitor gets store-ready apps without a rewrite.
2. **react-webcam + quagga2 → `@capacitor-mlkit/barcode-scanning`** (native, on-device ML Kit, torch/autofocus, actively maintained). quagga2 is 1D-only with well-known reliability problems; zxing-js is in maintenance mode. Web build falls back to native `BarcodeDetector` API + manual entry.
3. **AI-computed health score → deterministic scoring engine; AI for explanations only**, generated once per ingredient/product and cached globally. Kills hallucination risk, makes scores auditable, and cuts AI cost by orders of magnitude.
4. **Re-sequenced phases: backend/auth/CI-CD stood up first, vertical feature slices after.** Original built 4 phases of disconnected UI before any backend existed and deferred deployment, testing, and monitoring to the final phase — the highest-risk shape a plan can have.
5. **Compliance built in, not bolted on:** target SDK 35 (Play), Xcode 26 SDK (Apple, mandatory since Apr 2026), Sign in with Apple, in-app account deletion, privacy manifests, WCAG 2.2 AA (EAA is enforced law in the EU since June 2025), GDPR handling of allergy data as sensitive.

## 1. Scope

In scope: PRD v2 §5 MVP for store launch; Phase 4 builds the v1.1 features (alternatives, shared lists), which ship with launch if the schedule holds or as the first post-launch release if not — launch is not gated on Phase 4. Out of scope: PRD v2 §6 exclusions.

## 2. Stack (verify versions at kickoff; these are current as of July 2026)

| Layer | Choice | Notes |
|-------|--------|-------|
| App shell | Capacitor 8.x (Node 22+, Xcode 26, Android Studio Otter+) | SPM default on iOS; SystemBars plugin for Android edge-to-edge (mandatory behavior with target SDK 35) |
| UI | React 19 + TypeScript + Vite 7 | React Compiler enabled if stable for the versions used |
| Styling | Tailwind CSS v4 (CSS-first config, design tokens in CSS) | No `tailwind.config.js` theme block — v4 uses `@theme` in CSS |
| Routing | TanStack Router (or React Router v7) | File-based, typed params |
| Server state | TanStack Query v5 | Cache, offline persistence via persister, optimistic updates |
| Client state | Zustand | Profile draft state, scanner UI state |
| Validation | Zod | Shared schemas client/server |
| Backend | Supabase: Postgres + Auth + RLS + Edge Functions (Deno) + Realtime + Storage | Free tier for dev; Pro ($25/mo) at launch |
| Barcode | `@capacitor-mlkit/barcode-scanning` (native); `BarcodeDetector` API fallback (web) | On-device, offline-capable |
| AI | OpenAI API — cost tier model (gpt-5.4-mini / nano class) via Edge Function only | Structured outputs; prompt+model version stored with every cached result |
| Product data | Open Food Facts API v2 (`/api/v2/product/{barcode}.json`) | Client-direct reads (per-user rate limit), write-through cache; bulk JSONL export for seeding; ODbL attribution |
| Nutrition enrichment | USDA FoodData Central (optional, US launch) | Only if US-first; defer otherwise |
| Push | FCM (Android) + APNs (iOS) via `@capacitor/push-notifications` | Not web push — unreliable on iOS |
| Analytics | PostHog (EU or US cloud per launch geography), consent-gated | Autocapture off; explicit event schema |
| Crash/perf | Sentry (Capacitor SDK) | Release health, crash-free rate |
| CI/CD | GitHub Actions: lint/typecheck/test on PR; web deploy (Cloudflare Pages/Vercel); native builds via Fastlane or cloud build (Appflow/Codemagic) | From Phase 0 |
| Testing | Vitest + React Testing Library; Playwright (web flows); Maestro (native smoke on device); scoring-engine golden-file tests | Continuous, per-phase |

## 3. Architecture Notes

- **Three-tier product data:** device cache (TanStack Query persist + SQLite via Capacitor for scanned products) → Supabase `products`/`ingredients` global cache → Open Food Facts origin. Scoring runs client-side against cached rule tables → verdicts work offline for cached products.
- **Catalog-scoped AI:** `ingredient_explanations` keyed by `(ingredient_id, locale, prompt_version)`. First user to hit an unexplained ingredient triggers one Edge Function generation; everyone else reads the row. Cost scales with unique ingredients (~10⁴–10⁵), not scans.
- **Verdict engine is pure TypeScript** shared between app and Edge Functions (single package, unit-tested, versioned rule data as JSON). No network needed to score.
- **RLS everywhere:** user-owned tables (`profiles`, `scan_history`, `lists`, `list_items`, `favorites`) row-locked to `auth.uid()`; shared lists via membership table; catalog tables read-public, write-service-role.
- **Failure handling:** OFF down → serve cache, queue history, banner state; OpenAI down → explanations show "unavailable", verdict/score unaffected (they never depend on AI); offline scan → queued lookup on reconnect.
- **Observability:** Sentry for crashes + Edge Function errors; PostHog funnel (install → first scan → verdict viewed → profile created → D1 return); Supabase logs + budget alert on OpenAI spend.

## 4. Phases

Six phases, each shippable/testable. Sequencing principle: walking skeleton first, then vertical slices.

### Phase 0 — Foundations & Walking Skeleton (was: none)
- Repo, Vite 7 + React 19 + TS strict, Tailwind v4 tokens (brand palette from PRD §8), ESLint/Prettier (or oxlint), Vitest.
- Supabase project: Auth (email + Apple + Google), initial schema migration, RLS baseline, typed client via `supabase gen types`.
- Capacitor 8 init: iOS (SPM) + Android (target SDK 35) shells; app icons/splash; runs on both simulators + one real device each.
- CI: PR pipeline (typecheck, lint, unit tests), web preview deploys, native debug build job.
- Sentry + PostHog wired with consent gate stub.
- **Exit criteria:** signed-in user on a physical iPhone and Android device sees a "hello" home screen served from the shared codebase; CI green; crash from a test button visible in Sentry.

### Phase 1 — Scan → Verdict Vertical Slice (was Phases 1+2, resequenced)
- Navigation shell: bottom tabs (Home, Scan, History, Lists, Profile), Layout, core UI primitives (Button, Card, Badge, Sheet, Modal).
- ML Kit barcode scanning: permission pre-prompt, scanner screen (torch, manual entry fallback), haptics; web fallback path.
- OFF lookup: client-direct v2 call → normalize (Zod) → write-through Edge Function to `products`; device cache.
- Scoring engine v1: nutrient banding + additive risk table + NOVA level; golden-file test suite (≥50 real products with expected scores committed to repo).
- Product result screen: score, breakdown, ingredients color-coded, nutrition table, source attribution, disclaimer.
- Seed DB: import OFF bulk JSONL slice for launch geography (top N products) so cache hit rate is high from day one.
- **Exit criteria:** scan 20 real products in a real supermarket; ≥85% found+scored; scan-to-result <3s; scoring tests green.

### Phase 2 — Profile & Personal Verdict (was Phase 3, now depends on real data)
- Onboarding: 3-screen walkthrough, camera pre-permission, profile wizard (skippable), anonymous-first with merge-on-signup.
- Dietary profile: allergies + severity, intolerances, diet patterns, custom avoid list; stored under RLS; flagged sensitive (excluded from analytics).
- Verdict engine: allergen taxonomy (derivatives: whey→milk, casein→milk, etc. — start from OFF allergen taxonomy), conservative unknown-handling, "may contain" → Caution; verdict banner on result screen with triggering rule.
- Scan history + favorites + notes (offline-capable, synced).
- Account management: delete account (full data purge), export data.
- **Exit criteria:** allergen test matrix passes (deliberately includes derivative and may-contain cases, zero false-Safe); history syncs across two devices.

### Phase 3 — AI Explanations & Search (was Phase 7 AI, moved earlier; search from Phase 4)
- Edge Function `explain-ingredient`: OpenAI structured output → `ingredient_explanations` cache; per-user rate limit; spend alert.
- Ingredient detail sheet: explanation, evidence framing ("established / suspected / speculative"), regulatory status, sources.
- Search: product name/brand (Postgres trigram index), barcode entry, filters (score band, diet compatibility); recent searches.
- Home screen: recent scans, quick actions, (optional) tip card.
- **Exit criteria:** explanation p95 latency <4s first-generation, <300ms cached; AI cost per 1k scans measured and < target; search returns relevant results for top-100 seeded products.

### Phase 4 — Lists, Alternatives, Sharing (was Phases 4 + 7 realtime)
- Shopping lists CRUD, check-off, add-from-scan/search; offline edits with sync.
- Alternatives: same-category better-score query over cached catalog; comparison cards; add-to-list.
- Shared lists: invite link → membership; Supabase Realtime live updates; simple LWW conflict policy.
- Push notifications (FCM/APNs): list invites; permission requested in context.
- **Exit criteria:** two accounts on two physical devices edit a shared list with <2s propagation; offline edit merge verified.

### Phase 5 — Hardening, Compliance & Store Launch (was Phase 8, expanded)
- Performance: bundle analysis, code splitting, image handling, virtual lists, cold-start profiling on low-end Android.
- Offline audit: airplane-mode walkthrough of every screen.
- Accessibility: WCAG 2.2 AA audit (screen reader pass on iOS VoiceOver + Android TalkBack, contrast, targets, focus), accessibility statement page (EAA).
- Security: RLS penetration checks (attempt cross-user reads with a second JWT), dependency audit, secrets review, rate limits on all Edge Functions.
- Privacy: consent flow final, Apple privacy manifest, Play Data Safety, GDPR records; allergy data audit (never in logs/analytics).
- Store prep: Play — target SDK 35, closed testing track requirements (new-personal-account testing rules), listing assets; Apple — Xcode 26 build, Sign in with Apple check, account deletion check, review notes with demo account + disclaimer rationale.
- E2E: Maestro smoke suite on device farm (scan flow mocked via manual entry), Playwright for web build.
- Beta: TestFlight + Play closed track, 2-week beta with instrumented funnel; fix top crashers; then phased rollout (10% → 50% → 100% on Play; phased release on App Store).
- **Exit criteria:** both stores approved; crash-free ≥99.5% in beta; activation funnel instrumented end-to-end.

### Post-launch (continuous)
- Weekly: funnel + retention review (PostHog), crash triage (Sentry), not-found-rate by region, AI spend.
- Iteration backlog: v1.1 items (alternatives polish, household profiles), photo-OCR not-found fallback (multimodal model), scoring-rules v2 with published methodology page.
- OFF data refresh job (nightly Edge Function cron for stale popular products, respecting rate limits/bulk exports).

## 5. Milestones (relative — no team-size data to anchor calendar dates)

| M | Gate |
|---|------|
| M0 | Phase 0 exit: skeleton on devices, CI green |
| M1 | Phase 1 exit: real-supermarket scan test passed |
| M2 | Phase 2 exit: allergen matrix zero false-Safe |
| M3 | Phase 3 exit: AI cost + latency targets met |
| M4 | Phase 4 exit: realtime shared lists on devices |
| M5 | Beta start (TestFlight/Play closed) |
| M6 | Store launch (phased) |

**[Open: calendar mapping requires team size/hours — see Report §8. Solo full-time with AI-assisted development, a reasonable planning envelope is 3–5 months to M6.]**

## 6. Dependencies

- Apple Developer Program + Google Play Console accounts (Play new-personal-account closed-testing requirement: 12 testers/14 days before production — start beta recruiting early).
- macOS with Xcode 26 (or cloud build service) — hard requirement for iOS.
- OpenAI API account with budget alerts; Supabase project; Sentry + PostHog accounts.
- OFF: no key needed; set proper `User-Agent`; comply with ODbL (attribution in-app; share-alike if redistributing derived DB).
- Name/trademark check ("FoodBuddy" vs "FoodInsight") before store listing work.

## 7. Team & Responsibilities

Assumed solo founder-operator (confirm): all roles, sequenced by phase. If adding one contractor, highest-leverage split: contractor owns UI implementation from Phase 1 while founder owns backend, scoring engine, and store/compliance. Design: use the palette + a component kit (e.g. shadcn/ui adapted to tokens) rather than commissioning a design system at MVP.

## 8. QA / Testing Plan (continuous, not a phase)

- Unit: scoring engine (golden files), verdict engine (allergen matrix — the safety-critical suite, gate for every release), normalizers (OFF payload fixtures including messy real records).
- Integration: RLS policy tests (SQL), Edge Function tests (Deno test), auth flows.
- E2E: Playwright (web) per PR on critical paths; Maestro (native) nightly + pre-release.
- Manual: real-supermarket scan session per release candidate; airplane-mode audit; VoiceOver/TalkBack pass.
- Release gate checklist: allergen suite green, crash-free ≥99.5% in beta cohort, no P0/P1 open, store checklists complete.

## 9. Release Plan

- Web PWA deploys continuously (preview → production) — serves as marketing surface + instant-demo, not the primary product.
- Native: trunk-based dev, release branches, Fastlane lanes (`beta`, `release`), phased rollouts, forced-update mechanism (min-version check on app start against a Supabase config row) for safety-critical fixes (e.g. verdict-logic bug).
- Hotfix path: web instant; native expedited review request + phased rollout halt.

## 10. Monitoring / Analytics

- Sentry: crash-free sessions/users, ANRs, Edge Function error rate, release health per version.
- PostHog (consent-gated, no sensitive dietary payloads): activation funnel, scan success/not-found (with region), verdict views, explanation opens, list usage, retention cohorts.
- Cost: OpenAI spend per day + per 1k scans; Supabase usage; alert thresholds.
- Data quality dashboard: not-found rate, stale-product rate, OFF error rate.

## 11. Risk Mitigation Plan

Carried from PRD §13 with owners/checks: allergen false-negative → release-gating test matrix + conservative defaults (engineering, every release); OFF gaps → seed + not-found funnel metric (product, weekly); AI cost → caching architecture + alerts (engineering, daily during launch); store rejection → checklists in Phase 5 + beta lead time (founder); EAA → Phase 5 audit before EU marketing (founder); scope creep → phase exit criteria are the contract — features not in PRD §5/§6 go to the post-launch backlog.

## 12. Post-Launch Iteration

Weekly metric review drives a single-priority iteration loop: (1) if activation <60% → onboarding/scan friction work; (2) if not-found >15% → data coverage work (OCR fallback, regional seeding); (3) if D7 <25% → verdict value work (alternatives quality, profile depth); (4) monetization experiments only after retention baseline holds. Quarterly: scoring-rules review against new FDA/EU labeling developments (front-of-pack labeling proposal is active at FDA); dependency + store-policy re-check (Play target SDK ratchets annually every August).
