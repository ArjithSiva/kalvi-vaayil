# KALVI_PLAN.md — rev 2: Kalvi Vaayil v2 (clean rebuild, built to scale)

> For the Antigravity agent. Owner: Arjith. Rev 2 supersedes rev 1 (kept as `KALVI_V1_AUDIT_AND_FEATURE_SPECS.md`, cited below as **v1-spec**).
> Read this whole file, then v1-spec Section 3 (the v1 bug list) and the v1-spec feature sections you are about to build.
> **Section 2 is locked.** Section 12 lists questions to ask Arjith before the phase that needs them.

---

## 0. Working rules (Arjith's standing preferences)

1. **Ask before guessing.** `ASK:` items must be asked before that phase starts.
2. **Findings first, code second.** Start every phase with findings + plan and wait for "go".
3. **No UI is built until a design direction is approved** (Phase 1 gate). Backend and platform work may proceed in parallel.
4. When Arjith suggests something, answer with your **recommendation plus the alternatives**.
5. If a request conflicts with Section 2, say so before changing anything.
6. After every change update `README.md`, `headsup.md` (project info, design direction, decisions, change log, file list) and `deployment.md`. One change-log line per task.
7. Branch per phase, small commits, never commit secrets, never run destructive commands against any database that is not local/test.
8. Every user-facing string exists in **English and Tamil** (`packages/i18n`); a parity check runs in CI and fails on missing keys, empty values or mismatched `{{variables}}`.
9. Nothing hard-coded that will change: AI model ids, limits, URLs, feature switches, colors. Config, catalog or tokens only.

---

## 1. What changed from rev 1 (and why)

| Item | Rev 1 | Rev 2 | Reason |
|---|---|---|---|
| D1 Base | Continue the existing repo | **Clean v2 rebuild**, port proven business rules from v1 | Arjith is fine wiping data and wants scalability to be showcased; patching a hackathon codebase caps both |
| D2 Hosting | Render, stay | Render **now**, but the app is stateless/portable (Docker, no `setInterval`, no local files) so it can move to Vercel/Fly/K8s without code changes | Showcase scalability, not a hosting vendor |
| D3 Design | Indigo + gold "Kolam Ink" was option A | **No violet/indigo/purple anywhere**; three new directions (Section 8); still gated | Arjith: "generic purple violet slop" |
| D4 AI | Groq only | **Groq + Gemini with automatic failover**, live model catalog, picker shows only models available right now | Arjith's request |
| D6 DB | Scoped DB, keep data | **Brand-new database, all data discarded**, schema redesigned | Arjith's call |
| New D9 | — | **Scalability is a deliverable**: load tests, multi-instance proof, architecture docs | Arjith wants to showcase it |

---

## 2. Decisions (LOCKED unless Arjith changes them)

| # | Decision |
|---|---|
| D1 | Build **`kalvi-vaayil-v2`** from scratch. Keep the old repo as `legacy/` (read-only reference; git tag `v1-aurex`). Do **not** fork EduMind: its domain (personal tutor) is smaller than this product's (roles, workshops, attendance, certificates). Port EduMind's *feel* (Section 7), and its components only if they are cleanly reusable. |
| D2 | Stack: pnpm monorepo · `apps/web` (React 19 + Vite + TypeScript strict) · `apps/api` (Node 22 + TypeScript + Express 5, modular monolith) · `packages/contracts` (zod schemas shared by both) · `packages/i18n`. MongoDB Atlas. |
| D3 | Design: fresh, **no violet/indigo/purple/magenta hues**, chosen from the three directions in Section 8 after mockups. |
| D4 | AI: providers Groq + Gemini behind one interface; automatic failover; live catalog; education-only **AI Tutor** + strictly grounded **workshop chat**; model picker everywhere AI is used. |
| D5 | Feature phases in scope: Certificates, Community, Recommendations, Accounts (reset password + email verification), PWA. Extra features in Section 9 are proposals. |
| D6 | New Atlas **project + free cluster** dedicated to this app; DB user scoped to one database; old data is not migrated. |
| D7 | Installable PWA (Chrome on Android, desktop, iOS "Add to Home Screen"). |
| D8 | Model lists are live from the providers; nothing hard-codes a model id. |
| D9 | Scalability deliverables (Section 10): stateless API, jobs/cache/storage behind ports, multi-instance proof, k6 results, ADRs, scaling doc. |
| D10 | Hosting for now: web on Vercel, API on Render (Docker image), region close to users; both remain swappable. |

---

## 3. Architecture (what "scalable" means here)

### 3.1 Repo layout
```
kalvi-vaayil-v2/
  apps/web/            React SPA (PWA)
  apps/api/            Express 5 modular monolith
  packages/contracts/  zod schemas -> TS types -> OpenAPI
  packages/i18n/       en.json, ta.json, parity checker
  packages/config/     tsconfig, eslint, prettier presets
  legacy/              v1 code, read-only (tag v1-aurex)
  docs/                architecture.md, scaling.md, adr/, runbooks/
  design/              approved mockups + tokens
  load/                k6 scripts + results
  docker/              Dockerfile.api, compose.yml, nginx.conf
```

### 3.2 API: modular monolith with clean seams
Modules (each has `routes`, `service`, `repo`, `schema`, `events`): `auth`, `users`, `orgs`, `workshops`, `sessions`, `registrations`, `attendance`, `presence`, `gatepass`, `assignments`, `resources`, `quizzes`, `certificates`, `ai`, `community`, `recommendations`, `notifications`, `feedback`, `admin`, `audit`.
Rules: a module never reads another module's collections — it calls that module's service or reacts to its events. This lets any module be extracted into a service later (ADR it, don't do it now).

**Ports and adapters** (interfaces in `apps/api/src/ports`, swappable implementations in `adapters`):
| Port | Now (free tier) | Scale-out adapter (documented, stub-tested) |
|---|---|---|
| `Storage` | Cloudinary or Cloudflare R2, **presigned direct upload** so files never pass through the API | S3 / R2 |
| `Mailer` | Resend or Brevo | SES |
| `JobQueue` | Mongo-backed (lease via `findOneAndUpdate`, retries with backoff, dead-letter) | BullMQ + Redis / SQS |
| `KeyValue` (cache, rate-limit counters, AI quotas, circuit state) | in-memory (dev) · Upstash Redis (shared across instances) | Redis cluster |
| `PubSub` (SSE fan-out) | in-process | Redis pub/sub |
| `LlmProvider` | Groq, Gemini | any OpenAI-compatible endpoint |
| `Clock`, `IdGen` | system | fakes for tests |

**Scheduler without `setInterval`:** recurring work (presence ticks, catalog refresh, cleanup, digests) is enqueued by a leader-elected scheduler (lease document with TTL) so *N* instances never double-run it. Works on Render, Vercel Cron-triggered endpoint, or Kubernetes CronJob.

**Operational contract:** 12-factor config validated by zod at boot (fail fast), `/healthz` (liveness), `/readyz` (Mongo + KeyValue), graceful shutdown (drain, stop consuming jobs), `pino` structured logs with `requestId`, OpenTelemetry-ready, protected `/metrics`, Sentry.

**API design:** `/api/v1`, OpenAPI generated from contracts and served at `/docs`; RFC 9457 problem+json errors; cursor pagination everywhere; `ETag`/`Cache-Control` on read-heavy lists; **idempotency keys** on registration and certificate issuing; per-user and per-IP token-bucket rate limits; request size limits per route; brotli/gzip.

### 3.3 Data model (MongoDB), designed for growth
* Every tenant-owned document carries `orgId` (default org = "Kalvi Vaayil"), so colleges/organisations can be added later without a migration. UI for orgs is Phase 11 (optional); the **data model is multi-tenant from day one**.
* `createdAt`, `updatedAt`, `deletedAt` (soft delete), `v` on all collections.
* Capacity invariants enforced by **unique indexes + transactions** (registration, waitlist promotion, certificate number).
* `outbox` collection: services write domain events in the same transaction; a relay publishes them to the job queue (notifications, emails, certificate rendering, recommendations refresh). No dual writes.
* Indexes designed per query and documented in `docs/data-model.md` with `explain()` output; `autoIndex` off in production, `sync-indexes` script.
* Seed generator (`pnpm seed:perf`) can create 100k users / 5k workshops / 500k registrations to test realistic plans.

### 3.4 Auth
Short-lived access JWT (15 min) + **rotating refresh token with reuse detection**, stored hashed in a `sessions` collection (device list, "log out everywhere", revoke on password change). `ASK:` delivery — httpOnly cookie works only when web and API share a site (custom domain with `app.` and `api.` subdomains); without a domain, use the Bearer scheme with the refresh token in memory/secure storage. Passwords: Argon2id (prebuilt binding) or bcrypt cost ≥ 12. Policy-based authorization (CASL or equivalent), not scattered `if (role === …)`. Audit log for admin/organizer actions. First admin comes from env on first boot only; `mustChangePassword`.

### 3.5 Frontend
* Vite + React 19 + TS strict; React Router 7 (lazy routes, loaders prefetch).
* **TanStack Query v5** with persisted cache (IndexedDB), query-key factory, optimistic mutations; Zustand only for tiny UI state.
* Forms: react-hook-form + zod resolver using `packages/contracts`.
* Styling: **Tailwind v4 (CSS-first tokens) + Radix primitives, restyled**; do not ship default shadcn look. Install only components that are used. One icon family.
* Motion: platform first (View Transitions, CSS `@starting-style`, scroll-driven animations) — see Section 7. `framer-motion`/`motion` only where CSS cannot (drag, gestures).
* i18next with namespaces per route, lazy-loaded.
* Long lists virtualized (TanStack Virtual).
* No analytics SDK from Enter; use cookie-less analytics later.

### 3.6 Quality gates
Vitest (unit), Testing Library, **Playwright** e2e (mobile 390 px + desktop, Tamil + English, offline), supertest + mongodb-memory-server (API), contract tests from zod, **k6** load tests, axe-core, Lighthouse CI. GitHub Actions: lint, typecheck, test, build, i18n parity, bundle-size budget, Docker build, preview deploys.

---

## 4. Port map (what to take from v1, what to leave)

Create `docs/port-map.md` **before coding** (v1 module → v2 module, "port / redesign / drop"), reading `legacy/server/src/models` and `controllers`. Starting list:

**Port the business rules (re-implement cleanly, with tests):**
roles admin/organizer/participant · organizer governance (`OrganizerSettings`, `QuotaRequest`, physical-event permission) · workshop lifecycle (`draft/published/completed/cancelled`; modes `online/physical/hybrid`) · registration with capacity + **waitlist promotion** (registration status `confirmed/cancelled`, attendance mode `online/physical/both`) · sessions (online link or physical) · attendance methods (`manual`, `qr`, `csv` roll-call/Meet-CSV import) and the **presence challenge** ("are you here?") · **gate pass QR** · announcements · in-app notifications · feedback · assignments + submissions · resources with extracted text · leaderboard · public participant portfolio `/p/:username` · public certificate verification · EN/TA copy (580 keys in `legacy/public/locales`) · demo seed data.

**Do not carry over (v1 defects, see v1-spec §3):** unauthenticated `/api/run-tests` that wipes the DB · hard-coded `admin123` admin · default JWT secret · missing `trust proxy` · `document.write` print windows (XSS) · `err.message` leaked to clients · GridFS-in-the-same-DB file storage · `setInterval` scheduler · boot-time seeding · certificate auto-issue with no PDF · client-trusted quiz score · Helvetica-only PDFs (no Tamil) · unused React Query + unused framer-motion · Enter analytics SDK, `.enter/`, template README · Tailwind 3+4 mix · every unused shadcn component · dead routes and components found by `knip`.

Run `knip`/`ts-prune` on the legacy repo and list dead code in the port map so nothing unused is copied.

---

## 5. Phases

Each phase ends with: CI green, tests for new logic, docs updated, a short demo checklist for Arjith. **Vertical slices:** each domain module ships its API and its UI together.

### Phase 0 — Scaffold & decisions (1–2 days)
Monorepo, TS strict, lint/format, contracts + i18n packages, env validation, `/healthz` `/readyz`, pino, Docker + compose (api + mongo + redis), CI, `docs/adr/0001…` (stack, modular monolith, ports/adapters, Mongo, auth), `docs/port-map.md`, `headsup.md`, `deployment.md`, real README.
Database: write Atlas steps **for Arjith** (new project, M0 cluster, `kv_app` user with `readWrite` on one DB, network access note) and set `dbName` explicitly in the connection.
`ASK:` Section 12 questions 1–6.

### Phase 1 — Design gate (parallel with Phase 2)
Deliver static, clickable HTML/CSS mockups of the 3 directions in Section 8 (login, participant dashboard, workshop detail with a registration state, AI Tutor, certificate page, gate pass; light + dark; English + Tamil; 390 px and 1280 px). **Stop.** Arjith picks; record in `headsup.md`, then build tokens + app shell (Phase 3a).

### Phase 2 — Platform core (3–4 days)
Auth/sessions/refresh rotation, users, orgs (data only), RBAC policies, audit log, adapters (Storage, Mailer, JobQueue, KeyValue, PubSub) with fakes + tests, outbox + relay, scheduler lease, error model, rate limiting, OpenAPI, account management (v1-spec §Phase 2: change name/password/username/email, avatar, forgot/reset password, email verification, data export, delete account).

### Phase 3 — Domain slices (4–6 days)
3a. Design tokens + app shell (needs Phase 1 decision): layout, bottom tab bar + "More" sheet, route transitions, skeleton kit, query layer, offline/waking states, language + theme switch.
3b. Workshops & sessions · 3c. Registrations + waitlist (transactions, idempotent) · 3d. Attendance (manual, CSV, **rotating QR**, presence challenge) + gate pass · 3e. Announcements, notifications (in-app + email via jobs), feedback · 3f. Assignments + resources (text extraction as a job) · 3g. Admin & organizer consoles.

### Phase 4 — AI platform (3–4 days) — see Section 6.

### Phase 5 — Quizzes & Certificates (3–4 days)
Follow **v1-spec §Phase 4** (organizer quiz builder, server-graded attempts, single idempotent eligibility engine, Tamil-capable PDF, HMAC-signed QR verification, revocation, LinkedIn/WhatsApp share), with these v2 changes:
* PDF generation is a **job** (`certificate.render`), result stored via the `Storage` port; the API never blocks on rendering.
* Sequential, human-friendly certificate numbers from an atomic counter per org/year (`KV-2026-000123`) in addition to the opaque verification id.
* **Verify API** `GET /api/v1/verify/:id` returns JSON (for employers/other systems) besides the web page; cache-friendly, rate-limited.
* Optional (Section 9): signed **Open Badges 3.0 / W3C Verifiable Credential** JSON with a public key at `/.well-known/`.
* Prove a Tamil participant name and Tamil workshop title render correctly (attach image in PR).
`ASK:` question 9.

### Phase 6 — PWA (1 day) — v1-spec §Phase 6, plus Section 7 items 9–10.

### Phase 7 — Community (2–3 days) — v1-spec §Phase 7; reactions/mentions/moderation produce events via the outbox; thread view updates through SSE (`PubSub` port) with polling fallback.

### Phase 8 — Recommendations & learning paths (1–2 days) — v1-spec §Phase 8; scoring runs as a nightly/on-demand job writing to a `recommendations` cache collection (so reads are O(1)).

### Phase 9 — Learning features (optional, pick from Section 9)
Flashcards + spaced repetition, notes/bookmarks, AI study planner, streaks/XP/badges.

### Phase 10 — Scale & showcase (2–3 days) — Section 10.

### Phase 11 — Polish & launch (1–2 days)
Accessibility audit (WCAG 2.2 AA), SEO/OG, privacy/terms (EN/TA), Sentry, uptime alerts, runbooks, final checklist (Section 11). Optional: orgs UI (colleges with their own branding).

---

## 6. AI platform

### 6.1 Providers and live catalog (D4, D8)
* `LlmProvider` interface: `listModels()`, `generate()` / `stream()` (async iterator), `countTokens?()`. Implementations: **Groq** (OpenAI-compatible `GET /openai/v1/models`), **Gemini** (`GET https://generativelanguage.googleapis.com/v1beta/models`, **paginated** with `pageSize`/`pageToken`, keep entries whose `supportedGenerationMethods` includes `generateContent`). Either key alone works; both enable failover.
* Normalise to `{provider, id, label, contextWindow, kind:'chat', capabilities, firstSeenAt, lastSeenAt, available}` and persist in `ai_models` (Mongo) + `KeyValue` cache (TTL 1 h). Exclude speech, TTS, embeddings, image/video, safety-classifier models by metadata first, id heuristics second.
* Refresh: scheduled job (hourly), admin "Refresh now", and immediately when a call returns *model not found/decommissioned*. A model missing from **two consecutive successful refreshes** → `available:false`.
* **The picker shows only models that are available right now.** A model that was removed disappears from every picker; users who had selected it are switched to *Auto* with a one-time notice. New models get a **New** badge for 14 days. The picker shows "Updated <time ago>".
* **No model ids in code.** Admin pins a *Smart* and a *Fast* slot per provider and an optional allow-list. If a pinned model disappears, the system auto-picks the best remaining chat model for that slot (largest context window, not excluded) and shows an admin banner.
* `Auto` (default) = follow the failover chain below. Users may pick a specific model per surface; the server validates against the catalog (never trusts client strings).

### 6.2 Failover (Gemini as fallback for Groq, and vice versa)
Chain per request: `[user-selected or Auto → provider A smart] → [provider B smart] → [provider A fast] → [provider B fast]` (order configurable in admin; default primary = Groq, fallback = Gemini).
* **Fail over on:** HTTP 429 (honour `Retry-After`, open the circuit for that duration), 5xx, network error/timeout, no first token within 8 s, model not found/decommissioned (+ trigger catalog refresh), context-length exceeded (jump to a model with a larger window).
* **Do not fail over on:** 400-class content/validation errors.
* **Circuit breaker** per model and per provider (3 failures in 60 s → open 60 s, then exponential up to 10 min), state in `KeyValue` so all instances agree.
* **Streaming:** fail over only before the first token; after that, surface a "Try again" action (no mixed-model answers).
* Response metadata (`model`, `provider`, `failedOver:boolean`) is returned and shown subtly in the UI ("Answered by … · backup model used").
* **Prompt portability:** system prompts and JSON-mode requests go through a provider-neutral builder; structured outputs are validated with zod and retried once; never returns raw model text as data.
* Per-user quotas (messages/10 min, per day), per-feature quotas, and a global daily budget guard stored in `KeyValue`; admin screen shows provider health, last refresh, error rates, failovers per day.

### 6.3 Surfaces
* **Workshop chat (strict):** chunk `extractedText` (700–900 tokens, overlap), BM25 in-process (optional upgrade: embeddings + **Atlas Vector Search** — check M0 limits first); **relevance gate before the LLM** (deterministic bilingual refusal when nothing matches); one system message with rules first, context fenced as untrusted; low temperature; strip reasoning tags; server-stored history; SSE streaming. Fixes the "how to make an omelet" bug; see v1-spec §3 ("AI quality") and §3d.
* **AI Tutor (education-only):** study help in any academic/skills subject, Tamil or English; cheap topic classifier + strict prompt; off-topic requests (recipes, entertainment gossip…) get a friendly bilingual refusal that offers a learning-related alternative; saved conversations (`ai_conversations`, 90-day TTL), quick actions (explain simply, practice questions, study plan, quiz me).
* **Quiz drafting, feedback summaries, flashcard generation, recommendation reasons:** all via the same service so failover, quotas and the picker apply everywhere.
* **Eval suite:** `apps/api/tests/ai/guardrails.eval.json` ≥ 60 prompts (off-topic EN/TA, jailbreaks, prompt-injection inside resources, on-topic, empty-material workshops); CI runs it against a **stub provider** (deterministic) and a nightly/manual job runs it against real providers. Targets: ≥ 95 % correct refusals, ≥ 90 % on-topic answered.

---

## 7. The "fluid" feel (EduMind-style) — a testable spec

> I have not seen EduMind's source in this session, so this is the spec of *techniques* that produce that feel, not a diff of the two apps. **If the EduMind repo is available, Phase 3a starts with a 1-page comparison** (route transitions, skeleton shapes, optimistic updates, AI streaming effect, bottom nav, button feedback, cache settings, font loading) and ports what is better.

1. **Instant open.** Render the shell from cached user + persisted query cache (IndexedDB) in < 100 ms; revalidate in the background. No blank screen on a cold API.
2. **No spinner navigation.** Route-shaped skeletons, `placeholderData: keepPreviousData`, prefetch on pointer-down/hover/in-viewport, preloaded route chunks.
3. **Optimistic UI** with rollback + toast for register/unregister, reactions, read-state, bookmarks, quiz answer autosave.
4. **View Transitions for navigation** (same-document): directional slide for forward/back using transition *types* and `:active-view-transition-type()`, shared-element morph from workshop card → detail hero via `view-transition-name`, animated list reorders for adds/removes. Compositor-only properties (`transform`, `opacity`), ≤ 250 ms, non-linear easing. Where unsupported, navigation simply happens without animation.
5. **Reduced motion done properly:** animations are opt-in inside `@media (prefers-reduced-motion: no-preference)`; no global `animation-duration: 0.01ms` hack; keep color/opacity transitions; if code waits for `transitionend`, continue when `getAnimations()` is empty.
6. **Streaming AI** token-by-token with incremental markdown, stop button, first-token skeleton; no layout jump as text arrives.
7. **Input responsiveness (INP < 200 ms):** `useTransition`/`useDeferredValue` for search and filters, break up long tasks (`scheduler.yield()` with fallback), virtualized lists, memoized selectors; verify with the Performance panel.
8. **Fonts without shifts:** self-hosted WOFF2 subsets (Latin + Tamil), preload the critical face, `font-display: swap`, **`font-size-adjust: from-font`** plus tuned fallback metrics so swaps don't shift layout; long-Tamil-label test.
9. **Dialogs/sheets:** native `<dialog>` / `popover` with `@starting-style` + `allow-discrete` enter/exit animation (top-layer); bottom sheets for mobile; swipe-back for drill-down screens; pull-to-refresh on lists.
10. **Mobile frame:** bottom tab bar + "More" sheet per role, `100dvh`, safe-area insets, 44 px targets, container queries so cards adapt to their column, not the viewport.
11. **One orchestrated moment:** the gate-pass reveal and the certificate unfurl are the signature animations; everything else is quiet and responsive to touch.
12. **Server feel:** warm p95 < 200 ms on hot endpoints, `ETag`/304, brotli, preconnect to the API origin, health ping on landing, keep-warm monitor, friendly "waking up" state if the first request is slow.
**Budgets (Lighthouse mobile, mid-tier phone, 4G):** Performance ≥ 90 · A11y ≥ 95 · Best Practices ≥ 95 · LCP < 2.5 s · INP < 200 ms · CLS < 0.05 · landing route JS < 170 kB gzip.

---

## 8. Design directions (gate) — none uses violet, indigo, purple or magenta

**Anti-"template" rules for all directions** (review every mockup against them):
* Hue ban for brand/accent/gradients: roughly 250°–330° (blue-violet to magenta). Category colors are chosen from the palette, not from that band.
* No decorative gradients, glow, glassmorphism, or purple-to-blue "AI" look. Flat, deliberate color; depth by layering and type, not blur.
* Don't chop everything into identical rounded cards with the same soft shadow. Use the right structure for the content: timelines for sessions, ledgers/tables for attendance, plain lists for resources, one hero object per screen. Radius and elevation scale by role.
* No tracked ALL-CAPS eyebrow labels, no "A · B · C" meta strings, no "WORD — fragment" labels, no arrows on every link, no monospace micro-labels as decoration. Sentence case. Numbered markers only for real sequences.
* Hero shows the real thing (next session, today's boarding pass, the certificate), not a stat row.
* One memorable element per screen; everything else quiet. Motion only where it explains a change, plus the single orchestrated moment.
* Copy is written in Tamil first and checked with Tamil text (line height, clipping), not Lorem ipsum.
* One icon family, no emoji as UI icons.
* Fonts must have real Tamil support, self-hosted. Candidates to test: Anek Tamil (variable width/weight), Noto Sans/Serif Tamil, Tiro Tamil, Mukta Malar, Hind Madurai, Catamaran — verify availability and rendering before committing.

**A. Olai (ஓலை) — palm-leaf scroll. Recommended.** Palette: soot `#1B1A17`, dried-leaf `#D9C58B`, chunam white `#F6F3EA`, deep palm green `#2F5D3A`, vermilion mark `#B8412B`. Structure: a "cord" line threads sessions/lessons together (strung leaf bundle), stylus-scratch dividers, certificates as unfurling leaf scrolls, headings in a serif Tamil face, body in a clean Tamil sans. Dark mode = soot with leaf-green text accents. Fits the product name (kalvi vaayil = gateway of learning) and the Tamil-heritage story. Risk: must avoid the "beige + terracotta" template look — keep green dominant and palette saturated, not creamy.
**B. Signal — Tamil Nadu transit and signage.** Traffic yellow `#F2B705`, black, white, signal red `#D62828`, rail-blue-grey `#3A4A5A` for neutrals. Bold condensed headings, strict grid, **boarding-pass gate pass**, **platform-board schedule** (departure-board rows), certificates as rail-ticket/permit style. Loud, functional, very mobile. Risk: needs discipline so it doesn't feel garish.
**C. Athangudi — Chettinad handmade tiles.** Oxide red `#A33B20`, ochre `#D69A2D`, teal-green `#1F6F6B`, lime-wash white `#F4F1E8`, charcoal `#2B2B2B`. Flat matte color fields, geometric tile motifs used sparingly for empty states, progress and certificate borders. Friendly and warm without being playful-childish. Risk: teal + ochre can drift to "boho"; keep geometry crisp.
Recommendation: **A** for story and cohesion across web, PWA icon, and certificates; **B** if you want the most distinctive, utility-first feel.

---

## 9. Feature catalogue (beyond the committed phases)

**Recommended showcase features (high impact, fit the architecture):**
1. **Rotating QR attendance** — QR code refreshes every 30 s (signed, short-lived), prevents screenshot sharing; scan history for organizers.
2. **Verifiable credentials** — certificates also exported as signed Open Badges 3.0 / W3C VC JSON with a published key; third-party `verify` API.
3. **Flashcards with spaced repetition** (SM-2) generated from workshop material; daily review queue; works offline.
4. **Live session companion** — polls, live Q&A with upvotes, "I'm lost" pulse, organizer view (SSE + `PubSub`).
5. **Semantic search** over workshops/resources/community using Atlas Vector Search (verify free-tier limits) with Tamil + English queries.
6. **AI study planner** from registered workshops + deadlines (EduMind's planner idea), calendar `.ics` feed per user.
7. **Learning paths + badges** with streaks/XP (opt-in, not noisy).

**Platform & trust:** Google sign-in, passkeys (WebAuthn), per-org branding and custom domains, public REST API with API keys + webhooks, feature flags, audit log viewer, status page, admin AI-usage and cost dashboard, content moderation tools, data export/delete.
**Learning:** notes and bookmarks per resource, peer review for assignments, study groups (private community rooms), Tamil voice input for the Tutor (Whisper-class model), read-aloud, offline lesson packs.
**Organizer tools:** workshop templates/duplicate, co-organizers, bulk messaging, certificate template designer, cohort analytics with AI summary of feedback, waitlist auto-promote with notifications.
**Distribution:** WhatsApp share and reminders (`wa.me` links; no paid API), web-push after PWA stabilises, shareable public workshop pages with OG images, calendar sync.
**Accessibility/i18n:** screen-reader labels in both languages, high-contrast theme, text-size control, more languages (Hindi, Telugu, Malayalam) through the same i18n package.

---

## 10. Scalability showcase (Phase 10 deliverables)

1. `docs/architecture.md` — C4 diagrams (Mermaid), request flows (registration, attendance scan, certificate issue, AI chat with failover), what is stateless and why.
2. `docs/adr/` — one-page ADRs for each major choice (modular monolith vs microservices, Mongo transactions, Mongo-backed queue vs Redis, SSE vs WebSocket, auth/session design, ports and adapters).
3. `docs/scaling.md` — "what breaks first and what we do": API CPU → add instances; Mongo connections → pooling + Atlas tier; hot read endpoints → cache + ETag; fan-out → Redis pub/sub; files → direct-to-storage; AI quota → failover + per-user budgets; jobs → swap to BullMQ/SQS; extraction path to services.
4. **Multi-instance proof:** `docker compose up --scale api=3` behind nginx, with tests showing (a) sessions work on any instance, (b) scheduler runs each job once, (c) rate limits and circuit state are shared, (d) SSE messages reach clients on other instances (Redis pub/sub).
5. **k6 load tests** in `load/`: browse workshops, register under contention (capacity never exceeded, no duplicates), attendance scan burst (e.g. 500 scans in 60 s), AI chat with stub provider, certificate verify. Publish p50/p95/p99, error rate, and the infrastructure used (free-tier numbers are labelled as such). Include a before/after for each optimisation (index added, cache added).
6. `pnpm seed:perf` with 100k users / 5k workshops; `explain()` evidence that hot queries use indexes.
7. A short **"Scale story" page in README** with the headline numbers and a link to the docs.

---

## 11. Definition of done
* CI: lint, typecheck, unit + integration + e2e, i18n parity, bundle budget, Docker build — green.
* Security smoke: no default secrets, no unauthenticated destructive routes, no error-message leaks, CSP + helmet, rate limits, input validation on every route, dependency audit clean.
* AI: guardrail eval ≥ targets; failover test (kill primary → fallback answers, circuit opens/closes); catalog test with mocked add/remove/new model; picker shows only available models.
* Certificates end-to-end incl. Tamil rendering and revocation.
* Phone test (real Android Chrome): install, standalone launch, offline shell + last schedule + gate pass, bottom nav, QR scan, Tamil text never clipped, dark mode.
* Perf/a11y budgets recorded in `headsup.md`. Docs updated.

---

## 12. Questions for Arjith (answer before the named phase; default = recommendation)
1. **P0 — Backend language/framework:** TypeScript + Express 5 *(default)*, or Fastify / Hono / NestJS (NestJS = more structure, more boilerplate)?
2. **P0 — Monorepo** (pnpm workspaces) with shared zod contracts? *(default: yes)*
3. **P0 — Domain:** will you buy a custom domain? It enables same-site cookies (`app.`/`api.`), stable certificate QR links and nicer sharing. *(default: use free domains for now; `VERIFY_BASE_URL` stays configurable)*
4. **P0 — Redis:** use Upstash free Redis for shared rate limits/circuit state/pub-sub? Without it, multi-instance behaviour can't be demonstrated fully. *(default: yes, behind the `KeyValue` port with in-memory fallback)*
5. **P0 — File storage:** Cloudinary or Cloudflare R2? *(default: R2 if you're fine adding a card-free account check; otherwise Cloudinary)* 
6. **P0 — EduMind repo:** can you upload the EduMind MERN zip so the "fluid feel" comparison in Section 7 is real, not assumed? *(strongly recommended)*
7. **P1 — Design:** pick A / B / C after mockups, or mix.
8. **P2 — Sign-in:** email/password + Google sign-in? Passkeys later? Organizer sign-up open or admin-approved? Email verification soft or hard? Account deletion: hard delete or anonymise-keep-certificates-valid? *(defaults: email + Google, approval, soft, anonymise)*
9. **P2 — Email provider:** Resend or Brevo (check current free limits); sending domain available? 
10. **P4 — AI:** do you have both a Groq and a Gemini key? Who sees the model picker (everyone on Tutor; workshop chat/quiz under "Advanced")? Messages per student/day? *(default: 40/day, 20 per 10 min)*
11. **P5 — Certificates:** auto-issue or organizer review as default? Signatory (organizer signature image, admin, both)? Show hours? Do you want the signed Open Badges/VC export now or later? *(defaults: auto-issue, organizer signature, show hours, later but schema-ready)*
12. **P7 — Community:** public Q&A visible to all logged-in users, or cohort-only first? *(default: cohort-only, public behind an admin toggle)*
13. **Scope:** which items from Section 9 do you want promoted into phases? *(default: rotating QR, flashcards, live companion, verifiable credentials)*

---

## 13. Environment variables (v2)
| Var | App | Purpose |
|---|---|---|
| `NODE_ENV`, `PORT`, `LOG_LEVEL` | api | runtime |
| `MONGODB_URI`, `MONGODB_DB_NAME` | api | dedicated database |
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` (≥ 32 chars) | api | tokens |
| `WEB_ORIGINS`, `VERIFY_BASE_URL`, `COOKIE_DOMAIN?` | api | CORS and stable QR base |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | api | first-admin bootstrap only |
| `GROQ_API_KEY`, `GEMINI_API_KEY` | api | providers (either enables AI; both enable failover) |
| `REDIS_URL?` | api | shared KeyValue/PubSub; absent = in-memory |
| `STORAGE_DRIVER`, driver keys | api | R2/Cloudinary |
| `MAIL_PROVIDER`, `MAIL_API_KEY`, `MAIL_FROM` | api | email |
| `SENTRY_DSN` | both | errors |
| `VITE_API_URL`, `VITE_VERIFY_BASE_URL` | web | API base and public verify base |
