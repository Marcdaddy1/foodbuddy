# FoodBuddy Documentation Modernization Report

**Date:** July 5, 2026
**Inputs reviewed:** `PRD.txt`, `FoodInsight App.txt`
**Outputs:** `FoodBuddy-PRD-v2.md`, `FoodBuddy-Implementation-Plan-v2.md`, this report

---

## 1. Executive Assessment

**Critical finding first:** the two source documents describe **different products**. `PRD.txt` is a PRD for "NotionAI Scholar," an AI note-taking/study app (React Native, GCP, Vertex AI, spaced repetition). `FoodInsight App.txt` is an implementation plan for "FoodBuddy," a food-scanning PWA. Per your confirmation, FoodBuddy is the project; the NotionAI PRD was treated as a wrong-file and **a new PRD was written from the FoodBuddy plan's implicit requirements plus current market research**. The NotionAI PRD was not modernized; nothing from it was carried into the FoodBuddy pack. `PRD.txt` should be moved out of this project folder to prevent future confusion.

**Strongest parts of the original FoodBuddy plan (retained):** the feature set itself (scan → analysis → history → lists → search) is well-chosen and matches what wins in this category; Supabase + RLS as the backend was and remains the right call for a small team; React + TypeScript + Vite + Tailwind remains current; Open Food Facts + AI-assisted analysis is the correct data strategy; the brand palette and 5-tab IA were kept; the phase discipline (objectives, tasks, deliverables) was kept as a format.

**What was outdated, weak, or invalid:** PWA-only distribution (broken on iOS for this app's needs, and misaligned with your mobile-first iOS+Android decision); the barcode stack (quagga2/zxing-js — weak and semi-abandoned vs native ML Kit); "GPT-4/GPT-4o" (two generations stale) and, more importantly, AI *computing* the health score (hallucination-prone, opaque, expensive, and against the market's 2026 shift to deterministic transparent scoring); backend, auth, testing, CI/CD, and monitoring all deferred to late phases; zero treatment of store compliance (target SDK 35, Xcode 26 mandate, Sign in with Apple, account deletion, privacy labels), the European Accessibility Act (enforced law since June 2025), GDPR sensitivity of allergy data, FDA "healthy"-claim regulation, or OFF rate limits/licensing; no success metrics, no cost model, no risk register.

**Most important updates made:** (1) platform strategy changed to Capacitor 8 native apps + web PWA from one codebase; (2) native ML Kit barcode scanning; (3) deterministic scoring engine with AI demoted to cached explanations — this one change fixes trust, cost, and offline behavior simultaneously; (4) plan re-sequenced around a walking skeleton and vertical slices with exit criteria; (5) a full compliance layer (stores, EAA/WCAG 2.2, GDPR, FDA positioning); (6) measurable success metrics and a safety-critical allergen test gate.

## 2. Outdated / Invalid Findings

| # | Original item | Why outdated/weak/invalid | What changed | Replacement | Priority |
|---|---------------|---------------------------|--------------|-------------|----------|
| 1 | `PRD.txt` = NotionAI Scholar | Wrong product entirely; plan and PRD contradict | — | New FoodBuddy PRD v2 written; old file to be archived | **Critical** |
| 2 | PWA-only distribution | iOS: no Background Sync/Periodic Sync/Background Fetch at all; push only for manually-installed home-screen apps and **unavailable in the EU** (iOS 17.4+); no store presence where scanner users search | iOS 26 improved home-screen web apps but gaps remain; EAA/DMA era did not restore EU web push | Capacitor 8: native iOS+Android + web PWA from same React code | **Critical** |
| 3 | react-webcam + quagga2 (or zxing-js) for scanning | quagga2: 1D-only, struggles with low light/blur/angles — i.e., real supermarket conditions; zxing-js officially maintenance-mode | Native on-device ML Kit via `@capacitor-mlkit/barcode-scanning` (Capacitor 7/8 support, torch, autofocus, actively maintained) | ML Kit native; `BarcodeDetector` API on web fallback | **Critical** |
| 4 | "OpenAI GPT-4 / GPT-4o" | Two model generations stale; July 2026 lineup is GPT-5.4/5.5/5.6 families with cheap mini/nano tiers (e.g. gpt-5.4-nano ~$0.20/1M input) | Continuous model turnover; structured outputs standard | Cost-tier current model via Edge Function, model+prompt version stored with outputs | High |
| 5 | "Product health score calculation using AI" | Opaque, inconsistent between runs, hallucination-prone, per-scan cost, breaks offline; market differentiator in 2026 is *deterministic transparent* scoring | Category trend: transparency as trust feature; scoring apps facing credibility scrutiny | Versioned deterministic rules engine (nutrient bands + additive risk classes + NOVA); AI generates cached explanations only | **Critical** |
| 6 | AI analysis per user/per scan (implied) | Cost scales with users; identical ingredient re-analyzed endlessly | — | Catalog-scoped caching: one explanation per (ingredient, locale, prompt-version), shared globally | High |
| 7 | Backend (Ph.6) and auth (Ph.5) after four UI phases; deployment/testing/monitoring all in Ph.8 | Integration risk piles up at the end; nothing shippable until late; modern practice is walking skeleton + CI/CD from day 0 | — | Phase 0 foundations (Supabase, auth, CI, Sentry) then vertical slices with exit criteria | High |
| 8 | No store-compliance content | Play requires **target SDK 35** for new apps (2026); Apple requires **Xcode 26 / iOS 26 SDK** builds since 28 Apr 2026; Sign in with Apple; in-app account deletion; privacy manifests/Data Safety; Play closed-testing rules for new personal accounts | Both stores ratcheted requirements in 2025–26 | Plan Phase 5 store checklist; PRD §10 store compliance NFRs | **Critical** |
| 9 | GDPR mentioned once, generic | Allergies/dietary restrictions are health-adjacent **sensitive** data; consent, encryption, analytics exclusion required | Enforcement climate tightened | PRD §10 privacy NFRs; plan: consent-gated analytics, data-purge, export | High |
| 10 | No accessibility law treatment (plan) | **European Accessibility Act enforced since 28 June 2025** for apps serving EU consumers; first lawsuits filed Nov 2025; Carrefour France ordered to fix its app June 2026; fines to ~€500k range | New enforced law + active litigation | WCAG 2.2 AA as launch requirement + accessibility statement + Phase 5 audit | High |
| 11 | No health-claims/regulatory positioning | FDA "healthy" claim final rule effective Feb 2025 regulates the term; wellness-software exemption (updated guidance Jan 2026) requires staying clear of diagnosis/treatment claims | New FDA rules + FOP labeling proposal in progress | PRD §10 regulatory positioning + persistent disclaimer + copy guidance | High |
| 12 | Open Food Facts integration with no rate-limit/licensing handling | OFF enforces 15 product reads/min, 10 searches/min per IP (per user if client-direct); IP bans for abuse; data is ODbL (attribution + share-alike) | OFF formalized rate limits and asks bulk users to use exports | Client-direct reads + write-through cache + bulk JSONL seeding + attribution | High |
| 13 | Tailwind "configure config file with custom palette" | Tailwind v4 (current) is CSS-first — tokens live in `@theme` CSS, not `tailwind.config.js` | v4 shipped: CSS-first config, OKLCH, cascade layers | Plan §2 styling row | Medium |
| 14 | No state-management decision | Modern default: TanStack Query v5 for server state + small client store | Ecosystem consolidation | TanStack Query v5 + Zustand + Zod | Medium |
| 15 | Real-time collaboration, aisle mapping, store suggestions, product reviews, trend analysis in core phases | Scope creep for an MVP; aisle mapping needs retailer data that doesn't exist for a startup | — | Realtime lists moved to v1.1; aisle mapping/reviews cut to backlog | Medium |
| 16 | No success metrics, no cost model | Can't evaluate launch; AI cost unbounded | — | PRD §11 metrics incl. cost-per-WAU guardrail | High |
| 17 | Push notifications assumed via PWA | See #2 — EU iOS gap, reliability issues | — | Native FCM/APNs via Capacitor plugin | High |
| 18 | "Penetration testing" as a task bullet | Vague; for this team size the concrete risk is RLS misconfiguration | — | Explicit RLS cross-user tests + dependency audit + Edge Function rate limits | Medium |
| 19 | Offline barcode scanning "with sync" via service worker | On-device ML Kit makes detection genuinely offline; lookup queueing handled in data layer, not SW hacks | — | Plan §3 failure handling | Medium |
| 20 | Naming: "FoodBuddy" vs folder "FoodInsight" | Unresolved identity; store listing + trademark risk | — | Flagged as open question | Medium |

## 3. Latest Mobile App Development Research Summary (applied, not generic)

- **Cross-platform in 2026:** Expo is the default for React-Native-first teams; **Capacitor is the recognized best path when the codebase and skills are web-React** — it wraps the existing Vite app, ships to both stores, and keeps a free web PWA. Capacitor 8 (current: 8.4, June 2026) uses SPM on iOS, requires Node 22/Xcode 26, and ships edge-to-edge support needed for target SDK 35. Chosen: Capacitor. Expo/RN remains the documented alternative if native UI fidelity later becomes a differentiator.
- **Store gates (verified):** Google Play — new apps must target **API 35** (Android 15); annual August ratchet expected. Apple — all App Store Connect uploads must be built with **Xcode 26 / iOS 26 SDK since 28 Apr 2026**. Play's new-personal-account closed-testing requirement affects beta planning.
- **iOS PWA reality (verified):** no Background Sync/Fetch; push requires home-screen install and is **not available in the EU**; iOS 26 defaults home-screen sites to web-app mode but the gaps above stand. Conclusion: PWA is a companion surface, not the product.
- **Barcode scanning:** native on-device ML Kit via Capawesome's Capacitor plugin is the current standard (multi-code, torch, autofocus); web libraries (quagga2 active-but-limited, zxing-js maintenance mode, html5-qrcode stalled) are fallback-only.
- **AI in food apps:** category leaders face scrutiny over opaque AI scores; deterministic scoring is being marketed as a trust feature. Current OpenAI pricing makes cached explanation generation near-free at catalog scale (nano/mini tiers ~$0.20–0.75/1M input), while per-scan AI scoring would still be needless cost and risk. Multimodal label-OCR is now cheap enough to plan as the v1.2 "product not found" fallback.
- **Data layer:** Open Food Facts remains the right primary source (free, ~global, ODbL) with formalized rate limits (15 product reads/min) and explicit guidance to use bulk exports for seeding — which the plan now does. USDA FDC only if US-first.
- **Frontend stack:** React 19 (Actions, `use`, compiler), Vite 7, Tailwind v4 CSS-first tokens, TanStack Query v5 + Zustand + Zod is the consolidated 2026 default for this class of app — minimal churn from the original React/Vite/Tailwind direction.
- **Regulatory:** EAA enforced June 2025 (WCAG/EN 301 549, applies to non-EU companies selling into the EU, active litigation); FDA "healthy" claim rule effective Feb 2025; FDA front-of-pack labeling proposal pending (watch — could change scoring-display norms); wellness-software exemption guidance updated Jan 2026 — informational positioning keeps FoodBuddy out of medical-device scope.
- **Supabase:** unchanged recommendation; current free tier (500MB DB, 50k MAU, 500k Edge Function invocations, 200 realtime connections) covers development and early launch; Pro $25/mo.

## 4. Updated PRD

Delivered as **`FoodBuddy-PRD-v2.md`** (full rewrite — see file).

## 5. Updated Project Implementation Plan

Delivered as **`FoodBuddy-Implementation-Plan-v2.md`** (full rewrite — see file).

## 6. Change Log

**Removed**
- NotionAI Scholar PRD content in its entirety (wrong product; file to be archived, not deleted, pending your confirmation).
- react-webcam, quagga2/zxing-js scanning stack.
- AI-computed health scores; per-scan AI analysis.
- PWA-only distribution and web-push dependence.
- From MVP: store aisle mapping, product reviews/ratings community, trend analysis, list templates, "health tip of the day" as a feature commitment (kept as optional), collaborative editing in MVP (moved v1.1).
- End-loaded big-bang Phase 8 (testing/security/deployment/monitoring as a final phase).

**Added**
- New FoodBuddy PRD: vision, personas, JTBD, prioritized scope, flows, measurable NFRs, success metrics, risk register, explicit assumptions.
- Capacitor 8 native shell strategy + store compliance (SDK 35, Xcode 26, Sign in with Apple, account deletion, privacy manifests, Play testing rules).
- Deterministic versioned scoring engine + safety-critical allergen verdict engine with conservative unknown-handling and release-gating test matrix.
- Catalog-scoped AI explanation caching with model/prompt versioning.
- OFF rate-limit/licensing handling + bulk seeding strategy.
- Phase 0 foundations; per-phase exit criteria; continuous QA plan; release/rollback plan incl. forced-update mechanism.
- Observability (Sentry, PostHog consent-gated), cost guardrails, EAA/WCAG 2.2 AA compliance workstream, GDPR sensitive-data handling, FDA positioning + disclaimers.
- Anonymous-first onboarding with merge-on-signup.

**Changed**
- Phase sequencing: backend/auth/CI first → vertical slices (was: 4 UI phases → auth → backend → integrations → everything else).
- AI role: scorer → explainer.
- Push: web push → native FCM/APNs.
- Tailwind config approach (v4 CSS-first); state management made explicit (TanStack Query v5 + Zustand); OpenAI model references updated to current tiers.
- Realtime collaboration: MVP → v1.1 with defined conflict policy.
- Retained deliberately: feature set and 5-tab IA, brand palette, typography direction, Supabase+RLS backend, React/TS/Vite core, phase-document format.

## 7. Strategic Recommendations

1. **Ship the scan→verdict loop to a real supermarket test before building anything else** (Plan M1 gate). Every other feature is worthless if scan success <85% in your launch region — and this is the cheapest thing to validate.
2. **Make the allergen verdict engine your quality moat.** Incumbents lead on score databases; a *reliably conservative* personal-safety verdict with a release-gating test matrix is both the highest-risk component and the strongest differentiator. Never let a false-Safe ship.
3. **Deterministic scores + published methodology page** as a marketing asset, not just an engineering choice — "we show our math" directly counters the growing distrust of AI-scored apps.
4. **Decide launch geography now** (Open Q1). It determines OFF coverage adequacy, USDA integration, EAA urgency, PostHog data residency, and beta recruiting. EU-first gets better OFF data but immediate EAA exposure; US-first gets a bigger market but thinner community data.
5. **Anonymous-first onboarding.** Forcing signup before the first scan is the top activation killer in this category; merge-on-signup is cheap with Supabase anonymous sessions.
6. **Instrument the not-found rate from day one** and treat it as the product's leading health metric; it tells you where data work beats feature work.
7. **Monetization: don't gate the verdict.** Category norm that works: free unlimited scanning + verdicts; paid tier for household profiles, advanced filters/analytics, unlimited AI explanations. Validate after D7 retention holds ≥25%.
8. **Keep the web PWA as a growth surface** (shareable product pages with score + verdict CTA → app install). It's nearly free with this architecture and gives you SEO-able product URLs incumbents underuse.

## 8. Open Questions

1. **Launch geography** — US, EU, or other? (Drives data strategy, compliance urgency, analytics residency.)
2. **App name** — FoodBuddy or FoodInsight? Store availability + trademark check not yet done.
3. **Team & timeline** — solo or with contractors? Hours/week? Needed to convert milestone gates into calendar dates.
4. **Monetization commitment** — freemium assumption confirmed, or launch fully free and instrument first?
5. **Budget ceiling** — monthly infra + AI + tooling budget? (Plan assumes ~$25–100/mo pre-scale.)
6. **iOS build path** — do you have a Mac with Xcode 26, or should the plan lock in a cloud build service (Appflow/Codemagic)?
7. **Cosmetics/household products (Open Beauty Facts) ever in scope?** Affects schema generality now vs later.
8. **Existing assets** — any wireframes, logo, or brand work beyond the palette? Any code already written against the old plan?
9. **Legal review appetite** — allergen-related disclaimers and EAA statement: template-based, or reviewed by counsel before launch?

---

*Verification note: platform/store/regulatory claims above were checked against current sources (July 2026): Capacitor 8 release notes, Capawesome ML Kit plugin docs, Apple Developer upcoming-requirements (Xcode 26 mandate), Google Play target-API policy (SDK 35), Open Food Facts API docs (rate limits), Supabase pricing, OpenAI pricing pages, EAA enforcement coverage incl. Carrefour ruling, FDA "healthy" rule and wellness-software guidance. Anything not verifiable was labeled as an assumption in the documents.*
