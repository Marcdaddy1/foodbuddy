# FoodBuddy — Product Requirements Document v2.0

**Status:** Modernized draft — July 2026
**Replaces:** PRD.txt (flagged: original PRD described a different product, "NotionAI Scholar")
**Companion doc:** FoodBuddy-Implementation-Plan-v2.md
**Change traceability:** See FoodBuddy-Modernization-Report.md §6 (Change Log)

---

## 1. Product Vision

FoodBuddy is a mobile-first app (iOS + Android, with a web PWA from the same codebase) that lets shoppers scan any packaged food product and instantly understand what's in it — ingredient safety, nutritional quality, and fit against their personal dietary profile — then act on that insight with alternatives and shopping lists.

**One-line positioning:** "Scan it. Understand it. Buy better."

**Differentiation vs incumbents (Yuka ~90M users, Trash Panda, Bobby Approved, Olive, Fooducate):**

1. **Personalized verdicts, not generic scores.** Every scan result is evaluated against the user's own allergies, sensitivities, and dietary rules — the top-line answer is "safe/caution/avoid *for you*," not just a universal 0–100.
2. **Transparent, deterministic scoring.** The health score is computed from published, auditable rules (nutrient thresholds, additive risk classes, processing level), not from an opaque AI judgment. AI is used to *explain*, never to *score*. This is where the market is moving in 2026 (deterministic scoring as a trust feature) and it avoids hallucinated ratings and inconsistency.
3. **Action loop built in.** Alternatives → shopping lists → household sharing closes the loop from "this is bad" to "buy this instead."

## 2. Problem Statement

Food labels are effectively unreadable for ordinary shoppers: ingredient lists use chemical nomenclature, additive E-numbers/INS codes carry no context, nutrition panels require reference knowledge to interpret, and dietary-restriction checking (allergens, vegan, gluten-free, keto) requires scanning fine print under time pressure in a store aisle. Existing scanner apps give a generic score but (a) don't personalize to the individual's restrictions, (b) increasingly rely on opaque AI scoring that produces inconsistent results, and (c) stop at the verdict without helping the user find and remember better options.

## 3. Target Users

**Primary personas:**

- **The Restricted Shopper** — has allergies, intolerances, or medical dietary constraints (celiac, nut allergy, lactose intolerance). Needs a fast, *reliable* "can I eat this?" answer. Highest stakes, highest retention potential. Failure mode is dangerous, so allergen detection must be conservative and clearly caveated.
- **The Health Optimizer** — no hard restrictions, but wants to avoid ultra-processed food, seed oils, added sugar, specific additives. Wants scores, comparisons, and trends. Most likely to convert to a paid tier.
- **The Household Buyer** — shops for a family with mixed needs (kid with allergy + partner on keto). Needs multi-profile awareness and shared shopping lists.

**Assumption (to validate):** initial market is English-speaking (US/UK/EU expat), mainstream grocery products. Open Food Facts coverage is strongest for EU products; US coverage is good but not exhaustive — manual-entry and "product not found → contribute" flows are mandatory, not edge cases.

## 4. Jobs To Be Done

1. *When I pick up a product in a store,* I want an instant verdict against my restrictions, *so I can* decide in under 5 seconds whether it goes in the cart.
2. *When a product is bad for me,* I want to see better alternatives available in my region, *so I can* still complete my shopping trip.
3. *When I find products that work,* I want them saved and organized into lists, *so I* never have to re-research them.
4. *When I don't understand an ingredient,* I want a plain-language explanation with the level of evidence behind concerns, *so I can* judge for myself.
5. *When I shop for my household,* I want lists shared with family members that update live, *so we* don't double-buy or buy unsafe items.

## 5. Core Features (MVP scope)

| # | Feature | Description |
|---|---------|-------------|
| F1 | **Barcode scan** | Native ML Kit camera scanning (EAN-8/13, UPC-A/E), torch toggle, tap-to-focus, haptic on detect, manual barcode entry fallback, "product not found" flow. |
| F2 | **Product verdict screen** | Personal verdict banner (Safe / Caution / Avoid for *you*, with triggering rule shown), deterministic health score (0–100 with grade band), ingredient list color-coded by risk class, nutrition facts with per-nutrient traffic lights, NOVA processing level, additive flags. |
| F3 | **Personal dietary profile** | Allergies (with severity), intolerances, diet patterns (vegan, vegetarian, gluten-free, keto, halal, kosher…), custom avoid-list of ingredients, per-household-member profiles (post-MVP: multi-profile). |
| F4 | **AI ingredient explanations** | On-demand plain-language explanation of any ingredient/additive: what it is, why it's used, evidence status of health concerns, regulatory status (EU/FDA). Generated once per ingredient, cached in DB, served to all users. Never generates the score. |
| F5 | **Alternatives** | For a scanned product: better-scoring products in the same category, filterable, one-tap add to shopping list. |
| F6 | **Scan history & favorites** | Chronological history with verdicts, search/filter, favorites, personal notes. |
| F7 | **Shopping lists** | Multiple lists, check-off, add from scan/search/alternatives, share list with household members (live sync). |
| F8 | **Search** | Text search by product name/brand/category; barcode manual entry; filter by score band and diet compatibility. |
| F9 | **Auth & sync** | Email/password + Apple + Google sign-in (Sign in with Apple is mandatory on iOS when other social logins are offered), anonymous "try before signup" mode with local-first data that merges on signup. |
| F10 | **Offline resilience** | Scanning queues when offline; history/lists/favorites readable offline; cached product data viewable; sync on reconnect. |

## 6. Feature Prioritization

**MVP (v1.0, store launch):** F1, F2, F3, F4, F6, F8, F9, F10 (basic), single-user lists (F7 without sharing).
**v1.1:** F5 alternatives, F7 shared lists with realtime sync.
**v1.2+:** multi-member household profiles, photo-based label OCR for products not in database (multimodal AI), price/availability data, trends dashboard ("your scanning habits"), widget/App Intents.

**Explicitly out of scope for MVP:** product reviews/ratings community, store aisle mapping, meal planning, calorie tracking (different product category), cosmetic/household product scanning (possible later via Open Beauty Facts).

## 7. User Flows

### 7.1 First launch
1. 3-screen value walkthrough (scan → verdict → alternatives).
2. Camera permission request with pre-permission explainer screen (permission denial is unrecoverable friction; explain first).
3. Quick dietary profile setup (skippable — profile editable later; skipping sets generic scoring only).
4. Land on Home with a prominent "Scan your first product" CTA. **No forced signup** — anonymous mode with device-local profile; signup prompted at first cross-device-worthy action (favorite, list creation) and data merges on signup.

### 7.2 Core scan loop
Scan tab → camera opens ≤1s → barcode detected (haptic) → lookup: local DB cache → Open Food Facts → result screen with personal verdict banner first, score second, details below → optional: tap ingredient for AI explanation → optional: view alternatives → add to list/favorites. If product not found: manual entry / photo-of-barcode retry / "help us add it" contribution flow.

### 7.3 Verdict interpretation
Result screen hierarchy (top to bottom): personal verdict banner (with the *specific rule* that triggered it, e.g. "Contains milk — your allergy"), overall score + grade, per-category breakdown (nutrition / additives / processing), expandable ingredient list, nutrition table, source attribution (Open Food Facts) + data freshness, disclaimer footer.

### 7.4 Shared list (v1.1)
Lists tab → list detail → invite via share link → invitee opens link → joins list → both see live check-offs (Supabase Realtime).

## 8. UX / Design Requirements

- **Design system:** single cross-platform design language (not separate Material/Cupertino skins) with platform-adaptive interaction details (back gestures, sheets, haptics). Tailwind CSS v4 design tokens (CSS-first config) as the single source of truth for color/spacing/type.
- **Brand palette (retained from original plan):** deep green `#2D5016`, leaf `#7CB342`, accent orange `#FF6B35`, surfaces `#FFFFFF`/`#F5F5F5`, alert red `#E53E3E`. Verdict colors must not rely on color alone (icons + text labels for color-blind users).
- **Typography:** Inter (headings) / system font stack or Open Sans (body). Dynamic type / font scaling support.
- **Dark mode:** required at launch (store-review and user expectation baseline in 2026).
- **Accessibility:** WCAG 2.2 AA. This is now a **legal requirement, not a preference** — the European Accessibility Act has been enforced since 28 June 2025 for consumer-facing apps serving EU users, with active litigation (e.g. Carrefour France ordered in June 2026 to make its app accessible). Requirements: screen-reader labels on all actionable elements, 44pt touch targets, contrast ratios, focus order, scanner accessible via manual entry, and a published accessibility statement.
- **One-handed, in-aisle use:** scan CTA reachable by thumb, results legible at arm's length, works in poor supermarket lighting (torch), interruptible (phone call, pocket) without losing state.

## 9. Functional Requirements

- FR-1: Barcode scan detects EAN-13/EAN-8/UPC-A/UPC-E within 2s in normal lighting on mid-range devices (2022+).
- FR-2: Product lookup order: local Supabase cache → Open Food Facts API v2 (client-direct, so OFF per-user rate limits apply rather than per-server-IP) → write-through to cache via Edge Function. OFF rate limits: 15 product reads/min, 10 searches/min — cache hit rate must make user-visible throttling impossible in normal use.
- FR-3: Deterministic scoring engine: published rule set combining nutrient thresholds (aligned to Nutri-Score-style banding), additive risk classes (maintained reference table with citations), and NOVA processing level. Versioned rules; score displays rule-version; recomputable offline for cached products.
- FR-4: Personal verdict engine: hard rules (allergen present → Avoid, with "may contain" mapping to Caution), diet-pattern compatibility (vegan/GF flags from taxonomy + ingredient inference marked as inference), custom avoid-list matches. Allergen matching must handle derivative ingredients (whey → milk) via ingredient taxonomy, and must fail *conservative* (unknown ingredient + declared allergy → Caution, never Safe).
- FR-5: AI explanations: generated server-side (Supabase Edge Function → OpenAI API, current cost-efficient tier, e.g. gpt-5.4-mini class), structured-output JSON, stored per-ingredient in DB with model + prompt version, human-reviewable, served from cache thereafter. Regeneration only on rule/prompt version bump. Zero client-side API keys.
- FR-6: History, favorites, lists sync across devices per account; anonymous-mode data stored locally and merged on signup.
- FR-7: Shared lists update in <2s for online members (Supabase Realtime); offline edits merge last-write-wins per item with tombstones.
- FR-8: Account deletion (in-app, store-policy mandatory) removes all personal data; export-my-data (GDPR Art. 20) produces JSON.
- FR-9: Push notifications (native FCM/APNs via Capacitor) for list-share invites and (opt-in) product recall/alert notices. Notification permission requested in context, never at first launch.

## 10. Non-Functional Requirements

- **Performance:** cold start ≤2.5s to interactive Home on mid-range Android; scan-to-result ≤3s with network, ≤1s on cache hit; result screen scroll at 60fps.
- **Availability:** product lookup degrades gracefully — OFF outage still serves cached products and queues history writes.
- **Security:** Supabase Auth (JWT), RLS on every table, all AI/external-API calls server-side, secrets in Edge Function env, TLS everywhere, certificate pinning evaluated for native builds, dependency audit in CI.
- **Privacy/compliance:** GDPR + CCPA. **Dietary restrictions and allergies are health-adjacent personal data — treat as sensitive**: explicit consent at profile creation, encrypted at rest, never sold/shared, excluded from analytics payloads. Consent-gated analytics (see plan §Monitoring). Privacy manifest (Apple) and Data Safety form (Play) must accurately declare collection.
- **Regulatory positioning:** FoodBuddy is a general-wellness informational tool. It must not diagnose, treat, or promise health outcomes (keeps it outside FDA medical-device software scope per the general-wellness exemption, updated guidance Jan 2026). Persistent disclaimer: informational only, not medical advice; allergen info depends on manufacturer data — always check the physical label. The word "healthy" as a claim is now an FDA-regulated term (final rule effective Feb 2025) — marketing copy must avoid implying products are "healthy" per FDA definition unless criteria are met; use "higher-scoring"/"better-rated" language.
- **Store compliance:** Android target SDK 35+ (Play requirement for new apps in 2026); iOS built with Xcode 26 SDK (mandatory for App Store Connect uploads since 28 Apr 2026); Sign in with Apple; in-app account deletion; accurate privacy labels.
- **Scalability:** stateless Edge Functions; product/ingredient cache is shared-global (one analysis serves all users — cost scales with *catalog*, not with users); Postgres with proper indexes (barcode unique index, trigram search on product name).

## 11. Success Metrics

- **Activation:** ≥60% of installs complete a first scan within 24h; ≥40% set up a dietary profile.
- **Core value:** scan → verdict success rate ≥85% (product found + scored); median scan-to-result <3s.
- **Retention:** D7 ≥25%, D30 ≥12% (scanner-app benchmarks; validate against own cohort data).
- **Engagement depth:** ≥30% of weekly actives use lists or favorites (leading indicator of retention).
- **Data quality:** product-not-found rate <15% in launch geography, trending down.
- **Cost guardrail:** AI + infra cost per weekly active user < $0.02 (achievable only with per-ingredient/product caching — see plan).
- **Quality:** crash-free sessions ≥99.5%; store rating ≥4.4.

## 12. Constraints

- Product data dependency: Open Food Facts (community data; variable completeness/freshness; per-user rate limits; attribution + share-alike obligations for redistributed data — ODbL license compliance required).
- Team: assumed solo-founder/small team with strong web skills (drives the Capacitor decision — see plan). **[Assumption — confirm]**
- Budget: managed services (Supabase, OpenAI API, EAS-equivalent build service or local builds) over self-hosted infra at MVP. **[Assumption — confirm]**
- Apple developer account + macOS/Xcode 26 access required for iOS builds (or a cloud build service, e.g. Ionic Appflow/Codemagic).

## 13. Risks

| Risk | Impact | Mitigation |
|------|--------|-----------|
| Allergen false-negative (app says Safe, product contains allergen) | Safety + legal + trust — highest-severity product risk | Conservative verdict logic (unknown → Caution), derivative-ingredient taxonomy, "always check the label" persistent disclaimer, no "allergen-free" absolute claims, incident review process |
| OFF data gaps in launch market | Core loop fails → churn | Not-found flow with contribution path, photo-OCR fallback (v1.2), measure not-found rate by region before marketing spend |
| AI cost blowout | Unit economics | Per-ingredient caching (analysis is catalog-scoped, not user-scoped), cheap model tier, budget alerts, hard rate limits per user |
| Score credibility challenges ("why did X get 30?") | Trust/PR | Deterministic published rules, versioned methodology page, per-factor breakdown in UI |
| App-store rejection (health claims, privacy labels, account deletion) | Launch delay | Pre-submission checklist in plan §Release; wellness-tool positioning; accurate labels |
| EAA accessibility enforcement (EU users) | Legal exposure, fines up to ~€500k range in some states | WCAG 2.2 AA from day one, accessibility statement, audit before EU marketing |
| Incumbent competition (Yuka et al.) | Growth | Differentiate on personalization + transparency + household lists; don't compete on database size claims |

## 14. Assumptions (explicit, need confirmation)

1. Solo/small technical team with React/TypeScript/Supabase competence; no dedicated native iOS/Android engineers.
2. Launch geography: US-first or EU-first — **undecided; materially affects data coverage, EAA urgency, and push-notification architecture. Must be decided before Phase 2.**
3. Monetization: freemium (free core scanning; paid tier for unlimited AI explanations, household profiles, advanced filters) — modeled on category norms; not yet validated.
4. No existing design system/wireframes beyond the palette and screen list in the original plan.
5. "FoodBuddy" name availability on both stores not yet verified (folder says "FoodInsight" — naming decision open).

## 15. Open Questions

Consolidated in FoodBuddy-Modernization-Report.md §8.

---

*Disclaimer requirement carried into all builds: FoodBuddy provides general informational content about food products and is not a medical device or a source of medical advice. Product data may be incomplete or outdated; users with allergies must always verify the physical product label.*
