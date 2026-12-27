# Kalvi Vaayil v2 (கல்வி வாயில்)

Bilingual (English / Tamil) workshop & learning platform — clean v2 rebuild engineered for horizontal scalability and portability.

## Monorepo Layout

```text
apps/
  api/                 Node 22 + Express 5 modular monolith + worker (Dockerized)
  web/                 React 19 + Vite + TypeScript strict (PWA, Direction A: Olai)
  android-twa/         Bubblewrap TWA config (package ID: in.kalvivaayil.app)
packages/
  contracts/           Shared Zod schemas -> TypeScript types -> OpenAPI 3.1
  i18n/                English & Tamil locales (1017 leaf keys) + CI parity checker
  config/              Shared tsconfig & ESLint presets
design/                Approved Olai tokens & HTML mockups
docs/                  Architecture, scaling, EduMind comparison, port-map, ADRs
docker/                Dockerfile.api, compose.yml, nginx.conf
load/                  k6 smoke test script
legacy/                Read-only v1 reference (git tag: v1-aurex)
```

## Quick Start (Local)

1. Install dependencies:
   ```bash
   pnpm install
   ```
2. Copy environment templates:
   ```bash
   cp apps/api/.env.example apps/api/.env
   cp apps/web/.env.example apps/web/.env
   ```
3. Start MongoDB (optional locally; add `--profile scale` for Phase 10 Redis):
   ```bash
   docker compose -f docker/compose.yml up -d mongo
   ```
4. Seed demo dataset (optional):
   ```bash
   pnpm --filter @kalvi/api seed
   ```
5. Run all quality checks:
   ```bash
   pnpm check
   ```
6. Start dev servers (and optional background worker):
   ```bash
   pnpm dev
   pnpm --filter @kalvi/api dev:worker   # optional; in production the API runs the worker inline
   ```

## Features added in this round

- **Installed app only** (the mobile website is unchanged): no pinch zoom, long-press menus or browser pull-to-refresh; a themed pull-to-reload; fewer Chrome autofill bars outside the login form.
- **Update app** button (More menu and Settings): removes the service worker and caches, then reloads the newest build. Sign-in is kept.
- Show-password button, quick tour, text size and reduce motion, profile photo, email change, signed-in devices.
- New app icon (the "Vaayil" doorway) and door-opening loader.
- Admin tabs: overview (today), system health, AI models, storage, settings, reports.
- AI limits per day (IST): 200 for real accounts, 20 for demo accounts (`@kalvivaayil.local`), editable in Admin → Settings.
- Organizers: lessons, several quizzes, assignments, manual attendance, certificate revoke, per-workshop Q&A board.

> **Storage cleanup deletes files.** With Cloudinary configured, the API deletes files older than 30 days under `workshops/` and `avatars/` (course materials, submissions, photos). It first runs about 5 minutes after boot, then once a day. Set `STORAGE_AUTO_CLEANUP=false` to run it only by hand from Admin → Storage.

## Web Routes

- **Public:** `/` (HomePage for guests, Dashboard for signed-in users), `/discover`, `/workshops/:id`, `/verify/:verificationId`, `/p/:username`, `/login`, `/register`, `/forgot-password`, `/reset-password`, `/verify-email`
- **Not found:** any other path renders a localized 404 page.
- **Authenticated:** `/paths`, `/tutor`, `/community`, `/certificates`, `/notifications`, `/gatepass/:workshopId`, `/settings`, `/change-password`
- **Role-gated:** `/organizer` (`organizer` / `admin`), `/admin` (`admin`)

## Quality Gates

- `pnpm i18n:check` — verifies `en.json` and `ta.json` have identical keys, non-empty values, and matching `{{variables}}` (**1017 leaf keys**).
- `pnpm lint` — ESLint across all workspaces.
- `pnpm typecheck` — TypeScript strict check across all workspaces (after building shared packages).
- `pnpm test` — Vitest unit, integration, and 64-prompt bilingual AI guardrails eval suite (`91` tests: 4 contracts, 68 API, 19 web).
- `pnpm format:check` — Prettier across all workspaces.
- `pnpm build` — production build for packages and apps (`pnpm build:web` builds only the web app and the packages it needs, as Vercel does).

## API Documentation

- `GET /healthz` — liveness probe.
- `GET /readyz` — readiness probe (MongoDB + `KeyValuePort`: Upstash REST or in-memory).
- `GET /docs` — OpenAPI 3.1 specification generated from `@kalvi/contracts`.
- `/api/v1/auth/*` — register, login, refresh rotation, logout, sessions, profile, password change/reset, email verify/change, avatar signed upload ticket, data export, account anonymisation.
- `/api/v1/users/p/:username` — public learner portfolio. **Opt-in:** returns 404 until the learner turns on "Show my public portfolio" in Settings.
- `/api/v1/workshops/*` — workshop CRUD (with organizer quotas & soft delete), sessions, search/filter. Drafts are visible only to their organizer and admins; session meeting links only to registered learners, the organizer and admins.
- `/api/v1/registrations/*` — atomic registration, waitlist auto-promotion preserving mode, roster.
- `/api/v1/attendance/*` — manual attendance, 30s rotating HMAC QR, presence challenge/confirm.
- `/api/v1/gatepass/*` — HMAC-signed gate pass (QR) issue & scan-to-attendance; a pass is reusable across a multi-session workshop and checks the learner into the session running now, once per session.
- `/api/v1/learning/*` — resources (Cloudinary signed direct uploads + text-extraction job), assignments (create, edit, delete), learner submissions (`GET .../my-submission`, `POST .../upload-ticket`, `409 ALREADY_GRADED` after grading), grading.
- `/api/v1/engagement/*` — announcements, in-app notifications, atomic feedback ratings (confirmed-registration gated, `GET .../feedback/me`, public `GET .../feedback/summary`).
- `/api/v1/certificates/*` — server-graded quizzes (`GET .../quiz/manage` for owners/admins; participant `GET .../quiz` omits answers), idempotent issuance (`KV-YYYY-NNNNNN`), on-demand bilingual PDF (`GET /:id/pdf`, Noto Sans Tamil + verify QR), rate-limited HMAC public verify API, revocation, `GET .../workshops/:id/issued` for organizers. A workshop can have several quizzes (`/workshops/:id/quizzes`, `/quizzes/:quizId`); a certificate needs every one passed.
- `/api/v1/ai/*` — live model catalog, education-only AI Tutor, strictly grounded workshop chat (Groq + Gemini failover), `GET /quota`, admin `GET /registry` and `POST /models/probe`.
- `/api/v1/language/*` — Bhashini EN↔TA translation, TTS read-aloud, and ASR voice input (3-step live ULCA pipeline discovery, cached in `KeyValuePort`, graceful `503` when unconfigured).
- `/api/v1/community/*` — posts, replies, helpful reactions, accept answer, pin, delete, moderation reports. `GET /boards` lists the general board and one Q&A board per workshop (members only).
- `/api/v1/courses/*` — modules and lessons per workshop, lesson progress, continue learning, learning paths.
- `/api/v1/system/*` — admin-only system health, today's counts, 30-day storage cleanup (with dry run).
- `/api/v1/recommendations` — explainable rule-based workshop recommendations.
- `/api/v1/admin/*` — stats, organizer approvals, AI & global settings, reports, audit log.

## Database CLI Scripts & Seed Accounts

- `pnpm --filter @kalvi/api sync-indexes` — sync all MongoDB indexes (required in production where `autoIndex: false`).
- `pnpm --filter @kalvi/api seed` — idempotent demo seed covering all features (refuses to run in production without `ALLOW_SEED=true`).

Default seed password: `DemoPass!2026` (override with `SEED_PASSWORD`).

| Email | Role | Notes |
|---|---|---|
| `admin@kalvivaayil.local` | `admin` | Full Admin & Organizer console access |
| `kathirvel@kalvivaayil.local` | `organizer` | Approved organizer with 4 workshops (hybrid, online, physical, draft) |
| `arunmozhi@kalvivaayil.local` | `participant` | Verified certificate (`KV-YYYY-000001`), Gate Pass, notifications, public `/p/arunmozhi`, graded assignment, submitted feedback, 2 saved AI Tutor chats (EN/TA) |
| `kavitha@kalvivaayil.local` | `participant` | Private portfolio (`portfolioPublic: false`), confirmed on hybrid workshop (ungraded assignment, no feedback yet), registrations, community question |
| `surya@kalvivaayil.local` | `participant` | Pending organizer request visible in `/admin`, waitlisted on `TypeScript Deep Dive (Full Cohort)` |
| `firstlogin@kalvivaayil.local` | `participant` | `mustChangePassword: true` — redirects and locks nav to `/change-password` on login |

## Android APK Releases (Bubblewrap TWA)

Signed Android APKs for `in.kalvivaayil.app` are built automatically by `.github/workflows/android-apk-release.yml` on `v*` git tags (or manually via `workflow_dispatch`, with an optional unsigned `dry_run` mode). See [deployment.md](deployment.md#7-android-apk-release-bubblewrap-twa) for PowerShell `keytool` + Base64 commands, `assetlinks.json` setup, the 4 required GitHub Secrets, and cutting a `v2.0.0` release.
