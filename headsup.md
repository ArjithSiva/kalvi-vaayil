# Headsup — Kalvi Vaayil v2

> Living project memory for continuity across sessions. Updated after every change.

## Project Info
- **Name:** Kalvi Vaayil v2 (கல்வி வாயில்)
- **Owner:** Arjith
- **Current Phase:** Core app complete, seeded, and deployment-ready (awaiting external cloud credentials & deploys)
- **Active Branch:** `main`
- **EduMind Reference:** `D:\Project\edumind-ai` (for Phase 3a fluid-UX comparison)

## Design Direction
- **Status:** **APPROVED — Direction A: Olai (ஓலை)** (palm-leaf scroll).
- **Palette:** Soot `#1B1A17`, dried-leaf `#D9C58B`, chunam white `#F6F3EA`, deep palm green `#2F5D3A` (dominant), vermilion mark `#B8412B`.
- **Fonts:** `Noto Serif Tamil` (headings) + `Noto Sans Tamil` (body).
- **Tokens:** `design/tokens.css`. Approved mockups: `design/mockups/olai.html`.

## Locked Decisions (Phase 0)
- **D1–D10:** Per `KALVI_PLAN.md` Section 2.
- **Q1 Backend:** TypeScript + Express 5 modular monolith.
- **Q2 Monorepo:** `pnpm` workspaces with shared `@kalvi/contracts` (Zod → OpenAPI) and `@kalvi/i18n`.
- **Q3 Domain:** Free Vercel + Render domains for now; `Authorization: Bearer` + rotating refresh tokens; configurable `VERIFY_BASE_URL`.
- **Q4 Redis:** Upstash free Redis behind `KeyValue` / `PubSub` ports with in-memory fallback.
- **Q5 File Storage:** Cloudinary (Option B) behind `Storage` port (card-free signed direct uploads).
- **Q6 EduMind Repo:** `D:\Project\edumind-ai`.

## Standing Rules (added in the audit pass)
- **Service worker (`apps/web/public/sw.js`):** same-origin GET only; never intercepts or caches API calls (any origin); navigations are network-first with the shell kept only as an offline fallback; `/assets/*` is cache-first. Do not re-add API caching: responses are user-specific.
- **Auth client:** refresh is serialised across tabs with the Web Locks API; the session is cleared only when the server rejects the refresh token (400/401/403), never on network errors or 5xx.
- **i18n:** locale JSON may be nested, but the app uses `keySeparator: false`, so `@kalvi/i18n` flattens at load time. Add new keys flat (`"quiz.title"`) and keep EN/TA in parity.
- **Secrets:** `SIGNING_SECRET` signs QR/certificate/gate-pass HMACs and must stay stable; `JWT_*` can be rotated.
- **Visibility:** public workshop endpoints never return drafts/cancelled workshops or meeting links to non-participants; private material goes through `requireWorkshopAccess`.
- **Portfolio:** private by default (`portfolioPublic`); learners opt in from Settings.
- **Certificates:** PDFs are rendered on demand (`pdf-lib` + `@fontsource/noto-sans-tamil`, needs `regenerator-runtime`); the worker does not pre-render.

## Decisions (2026-12 feature round)
- Installed-app restrictions apply only in standalone mode; the mobile website keeps zoom, long press, refresh and autofill. Login keeps autofill.
- Icon: doorway ("Vaayil"). Loader: door opening.
- Storage auto-cleanup is strictly opt-in (`STORAGE_AUTO_CLEANUP=true`) and orphan-only by default: it only deletes unreferenced Cloudinary files under `workshops/` or `avatars/` and never deletes active materials, submissions, or avatars. Full 30-day purge requires an explicit admin-only manual call (`mode: "expired"`).
- AI daily limits: 200 real, 20 demo (admin-editable).
- Coursera-like scope: modules, lessons, progress, continue learning, learning paths. No video lessons, ratings or categories.

## Known Gaps / Next
- LiveKit keys are set in the environment but unused. Options offered: (A) live classes with auto attendance, (B) live class only, (C) phase 2. Waiting for a choice.
- Presence-challenge has API routes but no screen.
- Chrome's keyboard autofill bar fix needs checking on a real Android phone.
- AI provider calls and Cloudinary deletion are not verified against the real services (no keys in the build workspace).
- `zod` 3.x advisory (`GHSA-mrhx-c7xc-m3w5`, oversized input memory use) is mitigated by the 100 kb body limit and `.max()` bounds; `zod` 4 migration is deferred to a dedicated branch.
- Compose `redis` service is under `profiles: [scale]` for Phase 10 multi-instance scaling (the API currently uses Upstash REST).

## Found While Working
- `legacy/server/src/controllers/presenceController.js#L207`: `checkMissedAlerts` counts `PresenceCheck` instead of `PresenceChallenge` for `totalChallenges`.
- `legacy/server/src/controllers/registrationController.js#L6-L36`: `registerForWorkshop` never reads `mode` from `req.body` and checks capacity non-transactionally.
- `legacy/server/src/controllers/workshopController.js#L12-L78`: `maxPhysicalEventsPerMonth` and `maxOnlineEventsPerMonth` are never enforced, and `createWorkshop` omits `mode` and venue/schedule fields.
- `legacy/server/src/controllers/feedbackController.js` vs `organizerController.js`: duplicate `submitFeedback` implementations with inconsistent rating updates.
- `legacy/server/src/models/Announcement.js` vs `Workshop.announcements`: duplicate announcement storage.

## Change Log
- `2026-12-26` [Feature round] Installed-app behaviour, update button, accessibility, quick tour, new icon and loader, AI model discovery/limits/failover fixes, admin health/models/storage/settings/reports, 30-day cleanup, community Q&A boards, multiple quizzes, lessons and learning paths, assignment edit/delete, manual attendance, certificate revoke, double-folder upload fix, text extraction for PDF/DOCX.
- `2026-12-20` [PWA Install UI + Bhashini Live Discovery] Added Olai raster PNG icons (`icon-192.png`, `icon-512.png`, `apple-touch-icon.png`), `PwaInstallProvider` / `usePwaInstall` with standalone & iOS Safari detection, lazy `IosInstallDialog`, and auto-hiding Install CTAs in `HomePage` hero, signed-in `.kv-bottom-nav`, and guest mobile `.kv-floating-controls`. Added optional `BHASHINI_USER_ID`/`BHASHINI_API_KEY`/`BHASHINI_PIPELINE_ID` (zero hardcoded pipeline/service IDs), `BhashiniPort`, `UlcaBhashiniAdapter` (3-step live ULCA discovery → raw Dhruva auth header → `KeyValuePort` cache + failover), `DisabledBhashiniAdapter` (`503`), `/api/v1/language/{status,translate,tts,asr}` (with scoped `1mb` JSON parser on `/asr`), `TranslateToggle` on workshop description/announcements/community posts, TTS/ASR on `TutorPage` (lazy-loaded 16 kHz WAV recorder), 18 flat EN/TA i18n keys (868 total), and unit/integration tests.
- `2026-12-20` [Docker Fix] Copied `packages/contracts/node_modules` into `docker/Dockerfile.api` `runner` stage so `zod` and `@asteasolutions/zod-to-openapi` resolve at runtime (fixed `ERR_MODULE_NOT_FOUND` on Render boot); verified all workspace runtime deps (`@kalvi/i18n` has none, `@fontsource/noto-sans-tamil` resolved via `apps/api/node_modules` → `/app/node_modules/.pnpm`).
- `2026-12-19` [Audit, Security, Cleanup & Perf] Enforced server-side `mustChangePassword` (strict method+path allowlist + fail-closed deleted-user 401); rejected `..`/`\\`/percent-encoded traversal in `assertOwnFile`; blocked `upload-ticket` after grading (`409`) and removed phantom `upsert` on `/grade` (`404`); required `deletedAt: null` + confirmed registration on `/evaluate`; rate-limited public `/certificates/verify/:id`; split `@kalvi/contracts/openapi` subpath so `apps/web` drops OpenAPI/zod-to-openapi from its bundle; converted `feedback/summary` to MongoDB `aggregate()`; added 7 compound indexes and safe `.lean()` reads; replaced 6 `as never` casts with `Types.ObjectId`; moved Compose `redis` to `profiles: [scale]`; upgraded `vitest` 3 → 4 (clearing all 5 dev advisories); updated docs and `.env.example`.
- `2026-12-19` [Seed Upgrade] Exported `seedDatabase()` from `apps/api/scripts/seed.ts` with Windows-safe CLI guard; added valid `https://` link resources, Assignment 1 (graded `arun` / ungraded `kavitha`) & Assignment 2 (unsubmitted), full-cohort `TypeScript Deep Dive (Full Cohort)` workshop (`capacity: 2`, valid `meetingLink`, `surya` waitlisted), feedback aggregate sync on `Workshop` & `OrganizerSettings`, 2 saved `kind: 'tutor'` AI chats (EN + TA), `kavitha` `portfolioPublic: false`, `firstlogin@kalvivaayil.local` (`mustChangePassword: true`), and idempotent `AuditLog` guard; added index-backed `seed-idempotency.test.ts` (72 tests total).
- `2026-12-19` [Slice 2 — Remaining Learner UIs] Added confirmed-only learner `GET /api/v1/learning/assignments/:id/my-submission` and `POST .../upload-ticket` (10 MB raw upload under `workshops/<ws>/assignments/<id>`), blocked overwriting graded submissions with `409 ALREADY_GRADED`, gated `POST /api/v1/engagement/workshops/:id/feedback` on confirmed registration and added `GET .../feedback/me`, added strict `?kind=tutor|workshop` filter on `GET /api/v1/ai/conversations`; built `AssignmentsLearnerPanel` (read-only after grading) and `FeedbackPanel` (public summary + confirmed-only submit/read) on `WorkshopDetailPage`; added responsive saved-conversation history UI to `TutorPage` (open, new chat, delete with active reset, locked while sending); added 25 flat EN/TA i18n keys (850 total), Node 26 `localStorage` fallback in `api-client.test.ts`, and Slice 2 API/web tests (71 total).
- `2026-12-19` [Slice 1 — Organizer Authoring + Security Quick Wins] Moved `CreateQuizSchema` into `@kalvi/contracts` (with `correctOption < options.length` refinement); added owner/admin `GET /api/v1/certificates/workshops/:workshopId/quiz/manage` returning `{ quiz: null }` when none exists (participant `GET .../quiz` never exposes answers); updated `StoragePort.getPublicUrl` & `CloudinaryStorageAdapter` to emit `/raw/upload/` for PDF/DOC resources and assignment submissions; added `QuizBuilderPanel`, `ResourceManagerPanel` (signed direct upload + link), and `AssignmentsManagerPanel` (create + grade submissions) inside `OrganizerToolsPanel`; added `/change-password` and enforced `mustChangePassword` redirect/nav-lock in `App`, `RequireAuth`, and `Layout` (leaving `/verify/:id` public); added `clearSession()` (`clearAuthStorage()` + `queryClient.clear()`) and native `<dialog>` account anonymisation flow in `SettingsPage`; updated `auth.passwordHint` to 8 chars and added 68 flat EN/TA i18n keys (825 total); added API & web unit tests (67 total).
- `2026-12-19` [Audit & Hardening] Full audit against `KALVI_PLAN.md`. Backend: atomic fixed-window rate limiter + per-account limits, atomic refresh rotation, constant-time login, mail failures no longer leak accounts, `SIGNING_SECRET`, configurable proxy hops, origin normalisation, stricter production env validation, 4xx error mapping, draft/meeting-link visibility, participant-only resources/quizzes/announcements/assignments, waitlist leave + promotion on capacity increase, attendance-mode validation, reusable multi-session gate pass, http(s)-only URLs, session end-after-start, 72-byte password limit, opt-in portfolio, on-demand Tamil certificate PDF, inline worker, mongoose 9 (clears critical mongodb advisories). Web: resilient API client, service worker rewrite, i18n flatten fix (raw keys were shown), state-aware workshop page (register/waitlist/leave, gate pass, attendance scan, materials, quiz, certificate + PDF), organizer tools (session QR, gate-pass check-in, announcements), QR on gate pass, organizer session form fix (invalid `attendanceMode`, meeting link), Settings bio + portfolio toggle, 404 route. Config: Vercel build commands + security headers, Dockerfile healthcheck, `.dockerignore`, CI format check, Prettier on all files. Tests: 61 (4 contracts, 49 API, 8 web).
- `2026-12-19` [Seed & Docs] Expanded `apps/api/scripts/seed.ts` to seed full idempotent dataset (admin, organizer, participants, pending organizer request, 4 workshops, sessions, registrations, gate pass, attendance, quiz & attempt, issued certificate `KV-YYYY-000001`, announcements, notifications, feedback, community post/reply, audit log); updated `README.md` and `deployment.md` with Upstash REST vars, worker service, `sync-indexes`/`seed`, and demo accounts.
- `2026-12-19` [Remaining Plan Features] Added `UpstashKeyValueAdapter` (REST) wired via env, standalone `apps/api/src/worker.ts` (outbox relay + `MongoJobQueueAdapter` processor for `certificate.render` & `email.send`), public portfolio API (`GET /api/v1/users/p/:username`), 64-prompt bilingual AI guardrails eval suite (`apps/api/tests/ai/guardrails.eval.json`), `OrganizerPage`, `AdminPage`, `NotificationsPage`, `PortfolioPage`, `GatePassPage`, `ForgotPasswordPage`, `ResetPasswordPage`, `VerifyEmailPage`, role-gated nav links, and 45 new EN/TA i18n keys.
- `2026-12-19` [Final Audit & Responsive Fixes] Raised top-bar mobile breakpoint to `960px`, added `white-space: nowrap; flex-shrink: 0` on `.kv-nav-link`, `overflow-x: clip` on `html/body`, `overflow-wrap: break-word` on headings/body/tags, prevented guest offline banner overlap with top-right floating controls (and fixed stale comment), added auto-close guard in `AuthModal` when already signed in, fluid padding on `VerifyCertificatePage`, and `try/catch` error handling in `SettingsPage` actions.
- `2026-12-19` [CI] Built shared workspace packages (`./packages/*`) before `pnpm typecheck` in `.github/workflows/ci.yml` so `@kalvi/contracts` and `@kalvi/i18n` `.d.ts` files exist on clean checkouts.
- `2026-12-19` [CI] Removed duplicate `version: 10` from `pnpm/action-setup@v4` in `.github/workflows/ci.yml` so it reads `packageManager` from `package.json`.
- `2026-12-19` [Top-Right Controls & Full-Screen Auth] Moved guest floating EN/தமிழ் + Dark/Light controls to top-right with safe-area alignment; polished authenticated top bar mobile/desktop alignment; changed first-visit `AuthModal` link text to "View what we offer" / "நாங்கள் வழங்குவதைப் பார்க்க"; linked Homepage Login/Register buttons to full-screen `/login` & `/register` pages with `← Back to Kalvi Vaayil`.
- `2026-12-19` [Guest UX & Modals] Removed top bar & bottom nav before login (compact floating EN/தமிழ் + Dark/Light controls pinned top-left); replaced homepage eyebrow with `Kalvi Vaayil` title; added dismissible combined `AuthModal` (Login/Register tabs + Close button) opening automatically on first guest visit; added course-click `<dialog>` registration popup on `/discover`; added 5 EN/TA i18n keys (660 total).
- `2026-12-19` [Public Gate & HomePage] Added public Olai `HomePage` (about Kalvi Vaayil, features cord-list, live rendered sample certificate scroll with QR preview); gated Dashboard, AI Tutor, Community, My Certificates, and Settings behind `RequireAuth`; guests see only Home, Discover, Login, Register (plus public `/workshops/:id` and `/verify/:verificationId`); added 29 EN/TA i18n keys (655 total); preserved redirect-after-login in `LoginPage`.
- `2026-12-19` [Audit & Full Wiring] Fixed CastError/11000/SyntaxError RFC 9457 error mapping, added `sanitizeBody` NoSQL/prototype sanitizer, fixed cross-organizer ownership checks on quizzes/certs/attendance/PATCH workshops, added registration seat-count rollback, wired AI Tutor/workshop-chat/models routes, Engagement (announcements, notifications, atomic feedback), Resources/Assignments (signed uploads), GatePass (HMAC issue+scan), Recommendations API, Community replies/accept-answer, Admin stats/reports, safe CLI `seed` + `sync-indexes` scripts, `HttpMailerAdapter`, 40 new EN/TA i18n keys (626 total), auto-refresh `apiFetch`, `AuthContext`, and full Olai web pages (`Dashboard`, `Discover`, `WorkshopDetail`, `Tutor`, `Community`, `Certificates`, `VerifyCertificate`, `Settings`, `Login`, `Register`).
- `2026-12-18` [Phase 6–10] Added installable PWA (`manifest.webmanifest`, `icon.svg`, `sw.js`, `vercel.json`), Community module (`posts`, `helpful`, `report`, outbox events), explainable Recommendations scoring engine + tests, `docker/nginx.conf`, `load/k6-smoke.js`, `docs/architecture.md`, and `docs/scaling.md`.
- `2026-12-18` [Phase 5] Implemented server-graded quizzes (`correctOption` never exposed), atomic sequential certificate numbering (`KV-YYYY-NNNNNN`), idempotent eligibility engine, outbox `certificate.render` dispatch, HMAC-signed public Verify API, revocation + `CertificateEvent` audit trail, and integration tests.
- `2026-12-18` [Phase 4] Implemented `LlmProviderPort`, Groq & Gemini adapters (paginated `listModels`), live model catalog (`AiModelModel`, two-miss retirement, 14-day `isNew`), `AiFailoverOrchestrator` with shared `KeyValuePort` circuit breaker (no failover on 400), BM25 chunking + bilingual pre-LLM relevance gate + `<think>` scrubber, and unit/integration eval tests.
- `2026-12-18` [Phase 3d–3g] Implemented attendance (manual, 30s rotating HMAC QR, presence challenge fixing v1 count bug), unified engagement schemas (`Announcement`, `Notification`, `Feedback`), expanded `AppSettings` for AI catalog pins/limits, admin organizer approval + audit log API, and integration tests.
- `2026-12-18` [Phase 3] Wrote `docs/edumind-comparison.md` (from `D:\Project\edumind-ai`); built Phase 3a Olai web shell (`tokens.css`, `global.css`, `AnimatedContent` inspired by React Bits, View Transitions, skeletons, `i18next`, TanStack Query v5, `vite:preloadError` guard); implemented Phase 3b (`workshops` + `sessions` with organizer quota enforcement) and Phase 3c (`registrations` + atomic capacity + waitlist auto-promotion preserving `mode`) with integration tests.
- `2026-12-18` [Phase 2] Implemented platform core: auth/sessions with refresh token rotation & reuse detection, orgs, users, audit log, policy RBAC, rate limiting, Zod validation, `Storage`/`Mailer`/`JobQueue`/`PubSub`/`Clock` ports + adapters (incl. Cloudinary signed uploads & Mongo job queue), outbox relay, TTL scheduler lease, OpenAPI auth routes, and `mongodb-memory-server` integration tests.
- `2026-12-18` [Phase 1] Arjith approved Direction A: Olai (ஓலை); added `design/tokens.css` and recorded decision in `headsup.md`.
- `2026-12-18` [Phase 1] Created static, clickable HTML/CSS design gate mockups (`design/mockups/{index,olai,signal,athangudi}.html`) for directions A (Olai), B (Signal), and C (Athangudi) without touching app code.
- `2026-12-18` [Phase 0] Initialized git repo (`v1-aurex` tag on `main`), created `phase-0-scaffold` branch, scaffolded `pnpm` monorepo (`packages/config`, `packages/contracts`, `packages/i18n`, `apps/api`, `apps/web`), Docker + Compose, GitHub Actions CI, ADRs 0001–0004, `docs/port-map.md`, `README.md`, `headsup.md`, and `deployment.md`.

## File List (Phase 0)
- `.gitignore`, `.prettierrc.json`, `package.json`, `pnpm-workspace.yaml`
- `.github/workflows/ci.yml`
- `packages/config/{package.json,tsconfig.base.json,tsconfig.node.json,tsconfig.react.json,eslint.base.mjs}`
- `packages/contracts/{package.json,tsconfig.json,eslint.config.mjs,src/index.ts,tests/contracts.test.ts}`
- `packages/i18n/{package.json,tsconfig.json,eslint.config.mjs,src/index.ts,scripts/check-i18n.mjs,locales/en.json,locales/ta.json}`
- `apps/api/{package.json,tsconfig.json,eslint.config.mjs,.env.example,src/config/env.ts,src/lib/logger.ts,src/lib/errors.ts,src/ports/keyValue.ts,src/adapters/memoryKeyValue.ts,src/db/mongo.ts,src/app.ts,src/server.ts,tests/health.test.ts}`
- `apps/web/{package.json,tsconfig.json,eslint.config.mjs,.env.example,index.html,vite.config.ts,src/main.tsx,src/App.tsx,tests/app.test.ts}`
- `docker/{Dockerfile.api,compose.yml}`
- `docs/{port-map.md,adr/0001-stack-and-monorepo.md,adr/0002-modular-monolith-and-ports.md,adr/0003-mongodb-and-multi-tenancy.md,adr/0004-auth-and-sessions.md}`
- `README.md`, `headsup.md`, `deployment.md`

## Files added in the feature round
- API: `modules/ai/quota.ts`, `modules/courses/`, `modules/system/`, `modules/resources/extractText.ts`, `tests/features.test.ts`
- Web: `components/{AccountExtras,ContinueLearning,DoorLoader,PasswordInput,PullToRefresh,QuickTour,UpdateAppButton}.tsx`, `lib/{accessibility,pwaNative}.ts`, `pages/{AdminPanels,PathsPage}.tsx`, `pages/workshop/LessonsPanel.tsx`, `public/*-v2.*`
