# Kalvi Vaayil v1 → v2 Port Map

Reference: `./legacy` (git tag `v1-aurex`, read-only).

## 1. Backend (`legacy/server/src` → `apps/api/src`)

| v1 Module / File | v2 Module | Action | Notes |
|---|---|---|---|
| `config/env.js`, `config/db.js` | `config/`, `db/` | **Redesign** | Zod fail-fast env validation, explicit `dbName`, `autoIndex: false` in prod, no GridFS. |
| `index.js` (`/api/run-tests`, boot seed, `admin123`) | `app.ts`, `server.ts` | **Drop / Redesign** | Drop `/api/run-tests`, drop boot seeding & hard-coded admin; CLI seed + env bootstrap only. |
| `middleware/auth.js`, `rbac.js`, `organizerGate.js`, `rateLimit.js` | `modules/auth/`, `common/` | **Redesign** | 15m JWT + rotating refresh in `sessions`, policy RBAC (CASL), `trust proxy`, token-bucket rate limits in `KeyValue`. |
| `controllers/authController.js`, `models/User.js` | `modules/auth/`, `users/`, `orgs/` | **Redesign** | Add `orgId`, `sessions`, email verify/reset, password change, delete/anonymise, export; port `/p/:username` portfolio. |
| `controllers/workshopController.js`, `models/Workshop.js`, `WorkshopCategory.js` | `modules/workshops/` | **Port + Redesign** | Port lifecycle, modes, capacity, organizer limits (fix missing monthly limits + missing fields in `createWorkshop`). |
| `controllers/sessionController.js`, `models/Session.js`, `SessionJoin.js` | `modules/sessions/` | **Port + Redesign** | Port sessions, join tracking, today's sessions; move QR rotation to `attendance/`. |
| `controllers/registrationController.js`, `waitlistController.js`, `models/Registration.js`, `Waitlist.js` | `modules/registrations/` | **Port + Redesign** | Port capacity + waitlist promotion via Mongo transactions + unique indexes; preserve `mode` and promote on any cancel. |
| `controllers/attendanceController.js`, `presenceController.js`, `services/presence.js`, `csvParser.js`, `models/Attendance.js`, `PresenceChallenge.js`, `PresenceCheck.js` | `modules/attendance/`, `presence/` | **Port + Redesign** | Port manual/CSV/QR + presence challenge; replace `setInterval` with lease-based scheduler; add 30s rotating QR; fix `PresenceChallenge` count bug. |
| `controllers/gatePassController.js`, `models/GatePass.js` | `modules/gatepass/` | **Port** | Port QR gate pass generation & scan-to-attendance for physical/hybrid workshops. |
| `controllers/announcementController.js`, `models/Announcement.js` + `Workshop.announcements` | `modules/announcements/` | **Redesign** | Unify duplicate announcement models into one module; dispatch notifications via outbox/jobs. |
| `controllers/assignmentController.js`, `models/Assignment.js`, `AssignmentSubmission.js` | `modules/assignments/` | **Port + Redesign** | Port assignments, submissions, scoring; move file storage from GridFS to `Storage` port; route AI eval through `ai/`. |
| `controllers/resourceController.js`, `services/textExtract.js`, `models/Resource.js` | `modules/resources/` | **Port + Redesign** | Presigned direct upload via `Storage` port (Cloudinary); run PDF/DOCX text extraction as a background job. |
| `controllers/certificateController.js`, `services/certificate.js`, `models/Certificate.js` | `modules/certificates/`, `quizzes/` | **Redesign** | Idempotent eligibility engine, server-graded quizzes, `certificate.render` job, Tamil-capable PDF, HMAC QR verify API, sequential IDs. |
| `controllers/aiController.js`, `services/ai.js` | `modules/ai/` | **Redesign** | Groq + Gemini `LlmProvider`, failover + circuit breaker, live catalog, BM25 + relevance gate, Tutor + Workshop Chat + eval suite. |
| `controllers/communityController.js`, `models/CommunityPost.js` | `modules/community/` | **Port + Redesign** | Port cohort Q&A; add post types, reactions, accepted answer, mentions, moderation (`Report`/`Mute`), SSE updates. |
| `controllers/feedbackController.js`, `organizerController.js` (`submitFeedback`), `models/Feedback.js` | `modules/feedback/` | **Port + Redesign** | Consolidate duplicate `submitFeedback`; update both Workshop and Organizer ratings atomically. |
| `controllers/notificationController.js`, `services/notification.js`, `models/Notification.js` | `modules/notifications/` | **Port + Redesign** | Port in-app notifications; add email templates (EN/TA) via `Mailer` port + outbox/jobs. |
| `controllers/adminController.js`, `quotaController.js`, `analyticsController.js`, `models/AppSettings.js`, `OrganizerSettings.js`, `QuotaRequest.js` | `modules/admin/`, `audit/` | **Port + Redesign** | Port organizer governance, categories, quota requests, analytics; expand `AppSettings` for AI catalog; add `audit` log. |
| `controllers/leaderboardController.js` | `modules/workshops/` | **Port** | Port 60% attendance + 40% task composite leaderboard (fix N+1 queries). |
| `scripts/testWorkflows.js`, `testWorkflowsHttp.js`, `seed.js` | `tests/`, `scripts/seed.ts` | **Drop / Redesign** | Replace with Vitest + Supertest + `mongodb-memory-server` + `pnpm seed:perf`; drop HTTP test runner. |

## 2. Frontend (`legacy/src` & `legacy/public` → `apps/web/src` & `packages/i18n`)

| v1 Area | v2 Target | Action | Notes |
|---|---|---|---|
| `public/locales/{en,ta}.json` (580 keys) | `packages/i18n/` | **Port** | Port all 580 EN/TA keys; add route namespaces + CI parity check. |
| `src/analytics.ts`, `@enter-pro/analytics-sdk`, `vite-plugin-enter-dev`, `.enter/` | — | **Drop** | Remove all Enter.pro leftovers. |
| `src/pages/{auth,participant,organizer,admin,public}/*` | `apps/web/src/features/*` | **Redesign** | Rebuild after Phase 1 design gate with TanStack Query v5, View Transitions, skeletons, mobile bottom nav. |
| `src/pages/participant/Certificates.tsx`, `public/VerifyCertificate.tsx`, `participant/GatePass.tsx` (`document.write`) | `apps/web/src/features/certificates/`, `gatepass/` | **Drop XSS / Redesign** | Remove `document.write` print windows; use server PDF + `@media print` CSS. |
| `src/components/shared/AIEvaluationModal.tsx`, `QRScanner.tsx`, `QuizPanel.tsx`, etc. | `apps/web/src/components/` | **Redesign** | Implement real evaluation endpoint, server-graded quiz UI, restyled Radix primitives. |
| `public/sw.js` | `apps/web/src/sw.ts` | **Redesign** | `vite-plugin-pwa` `injectManifest` mode, offline shell + gate pass cache + maskable icons. |

## 3. Dead Code Found in `./legacy` via `knip`

- **Unused files (32 in `src/`):** `src/App.css`, `src/components/shared/WorkshopGallery.tsx`, `src/hooks/use-mobile.tsx`, and **29 unused shadcn/ui components** (`accordion`, `alert-dialog`, `alert`, `aspect-ratio`, `avatar`, `breadcrumb`, `calendar`, `carousel`, `chart`, `checkbox`, `collapsible`, `command`, `context-menu`, `drawer`, `form`, `hover-card`, `input-otp`, `menubar`, `navigation-menu`, `pagination`, `popover`, `radio-group`, `scroll-area`, `separator`, `sidebar`, `slider`, `toggle-group`, `toggle`, `use-toast`).
- **Unused dependencies (29 in `package.json`):** `framer-motion`, `recharts`, `zod`, `react-hook-form`, `@hookform/resolvers`, `cmdk`, `vaul`, `date-fns`, `react-day-picker`, `input-otp`, `embla-carousel-react`, `react-resizable-panels`, and 17 `@radix-ui/react-*` packages (plus `@tanstack/react-query` unused in components).
- **Unused devDependencies (7):** `@babel/core`, `@babel/plugin-transform-react-jsx`, `@tailwindcss/postcss`, `@tailwindcss/typography`, `@vitejs/plugin-react`, `eslint`, `pnpm`.
- **Unused exports/types:** 39 unused exports (including `NOTIFICATION_ICON` in `src/utils/notifications.ts`) and 14 unused exported types in `src/types/index.ts`.
