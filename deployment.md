# Deployment Guide — Kalvi Vaayil v2

Order matters: **Atlas → API on Render → indexes → Web on Vercel → point the API back at the web URL.**

## 1. Infrastructure Setup (One-Time, Free Tier)

### A. MongoDB Atlas
1. Create a **new Project** `kalvi-vaayil-v2` and an **M0 Free** cluster near your users (e.g. Mumbai `ap-south-1`). MongoDB server 6.0+ is required (Atlas M0 is fine).
2. **Database Access:** create user `kv_app` with a strong generated password and **`readWrite` on the `kalvi_vaayil` database only**.
3. **Network Access:** Render's free tier has dynamic outbound IPs, so allow `0.0.0.0/0` and rely on the strong password.
4. Copy the SRV connection string → `MONGODB_URI`; set `MONGODB_DB_NAME=kalvi_vaayil`.

### B. Cloudinary (file storage, no card)
Copy **Cloud name / API Key / API Secret** into `CLOUDINARY_*` and set `STORAGE_DRIVER=cloudinary`. Without it the API falls back to in-memory storage and **uploads are lost on every restart** (the API logs a warning at boot).

### C. Upstash Redis (shared rate limits and AI quotas, REST API)
Create a database in the same region as Render. Copy **REST URL / REST Token** into `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN`. Without it, limits live in API memory (reset on restart, not shared between instances).

### D. Mail provider (needed for email verification and password reset)
Create a [Resend](https://resend.com) or [Brevo](https://brevo.com) account, verify a sender, and set `MAIL_PROVIDER` (`resend` or `brevo`), `MAIL_API_KEY`, `MAIL_FROM`. Without it **no emails are delivered**.

### E. AI providers (optional but recommended)
`GROQ_API_KEY` ([console.groq.com](https://console.groq.com)) and/or `GEMINI_API_KEY` ([aistudio.google.com](https://aistudio.google.com)). With both, the API fails over automatically.

## 2. Environment Variables

### `apps/api` (Render)
| Variable | Required | Description |
|---|---|---|
| `NODE_ENV` | Yes | `production` |
| `PORT` | No | Render injects it; the Dockerfile health check follows it |
| `MONGODB_URI` / `MONGODB_DB_NAME` | Yes | Atlas SRV URI / `kalvi_vaayil` |
| `JWT_ACCESS_SECRET` | Yes | Random, 32+ chars |
| `JWT_REFRESH_SECRET` | Yes | Random, 32+ chars, **different** from the access secret (boot fails otherwise) |
| `SIGNING_SECRET` | Yes (recommended) | Random, 32+ chars. Signs QR codes, certificate links and gate passes. Keep it stable: changing it invalidates verify links already issued. Falls back to `JWT_ACCESS_SECRET` if empty |
| `WEB_ORIGINS` | Yes | Your Vercel URL(s), comma-separated, **no trailing slash** |
| `VERIFY_BASE_URL` | Yes | Public web URL (used in emails and certificate QR codes). Must not be localhost in production |
| `TRUST_PROXY_HOPS` | No | Reverse-proxy hops in front of the API. Default `1` (Render). Wrong values make every user share one rate-limit bucket |
| `INLINE_WORKER` | No | Runs the outbox/job worker inside the API. Default `true` in production. Set `false` only if you run a separate worker |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | First boot | Bootstraps the first admin (forced to change password) |
| `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` | Recommended | See 1.C |
| `STORAGE_DRIVER`, `CLOUDINARY_*` | Yes | See 1.B |
| `GROQ_API_KEY`, `GEMINI_API_KEY` | Recommended | See 1.E |
| `STORAGE_AUTO_CLEANUP` | No (default `false`) | Strictly opt-in. Set `true` only to schedule daily orphan-only cleanup (deletes unreferenced files only; active resources, submissions, and avatars are never deleted automatically). Explicit 30-day purge is manual only via Admin → Storage (`mode: "expired"`) |
| `BHASHINI_USER_ID`, `BHASHINI_API_KEY` | Optional | Enables EN↔TA translation, TTS, and ASR via live ULCA pipeline discovery (`BHASHINI_PIPELINE_ID` optional override). Disabled cleanly (`503`) when unset |
| `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` | Optional | Enables in-app LiveKit live classes with automatic attendance (`wss://...` URL for browser; API converts to `https://` for `RoomServiceClient`). Fails closed (`503`) when unset. Set LiveKit Cloud webhook URL to `https://<render-api>/api/v1/webhooks/livekit` |
| `MAIL_PROVIDER`, `MAIL_API_KEY`, `MAIL_FROM` | Recommended | See 1.D |
| `LOG_LEVEL`, `SENTRY_DSN` | No | `info` / optional error tracking |

### `apps/web` (Vercel)
| Variable | Required | Description |
|---|---|---|
| `VITE_API_URL` | Yes | Render API base URL, no trailing slash (e.g. `https://kalvi-api.onrender.com`). Read **at build time**, so redeploy after changing it |

## Before deploying this release

1. **Keep `STORAGE_AUTO_CLEANUP` unset or `false` unless you want scheduled orphan-only cleanup.** Scheduled cleanup never deletes active course materials, submissions, or avatars; the 30-day retention purge runs only when an admin manually invokes `mode: "expired"`.
2. In Cloudinary → Settings → Security, allow delivery of PDF and ZIP files, or PDF materials may not open.
3. Run `pnpm install` (new API dependencies: `unpdf`, `mammoth`) and run `sync-indexes` (step 2 below).
4. Files uploaded by the previous version may sit under a doubled folder path; re-upload any that do not open.
5. After deploy, open Admin → AI models and press "Test models and find working ones", then check Admin → System health.
6. Installed phones: the app icon changes when the app is reinstalled (Android may also refresh it by itself later).

## 3. Deploy Steps

1. **API (Render Web Service)**
   - Connect the repo → **Docker** → Dockerfile `docker/Dockerfile.api`, context `.`.
   - Health check path `/healthz` (readiness: `/readyz`).
   - Add the API variables above. You do **not** need a separate background worker: the job processor runs inside the API (`INLINE_WORKER`). Certificate PDFs are rendered on demand, so nothing is queued for them.
2. **Database indexes (run once, and after any schema change)** — production has `autoIndex` off, so without this the unique constraints (emails, seats, certificates) do not exist:
   ```bash
   MONGODB_URI="..." MONGODB_DB_NAME="kalvi_vaayil" pnpm --filter @kalvi/api sync-indexes
   ```
3. **Demo seed (optional, staging only):**
   ```bash
   ALLOW_SEED=true SEED_PASSWORD="YourStrongDemoPassword!" MONGODB_URI="..." pnpm --filter @kalvi/api seed
   ```
4. **Web (Vercel)** — `apps/web/vercel.json` already carries the right commands; they build the shared packages first:
   - Root directory `apps/web` (keep "Include source files outside of the Root Directory" enabled).
   - Install `cd ../.. && pnpm install --frozen-lockfile`, build `cd ../.. && pnpm build:web`, output `dist`.
   - Set `VITE_API_URL`, deploy.
5. **Close the loop:** copy the final Vercel URL into Render's `WEB_ORIGINS` and `VERIFY_BASE_URL` and redeploy the API.
6. **First sign-in:** log in with `ADMIN_EMAIL`/`ADMIN_PASSWORD`; the web app redirects to `/change-password` and locks navigation until the password is changed.

## 4. Smoke Test After Deploy
1. Open the web URL, register a learner, and check the verification email arrives.
2. As admin, approve an organizer; as organizer create and publish a workshop with a session (add a meeting link).
3. As the learner register, open the gate pass (QR visible), scan attendance, take the quiz, evaluate the certificate, and download the PDF (Tamil name renders correctly).
4. Check `GET <api>/readyz` returns `ok`.
5. Redeploy the web app once, reload the site in a browser that already visited it, and confirm it loads (service worker update path).

## 5. Operations Notes
- **Render free cold starts:** the API sleeps after 15 minutes idle and takes about 30–60 s to wake. The web app keeps the user signed in during that time. Ping `/healthz` every 10 minutes (UptimeRobot, cron-job.org) to avoid it.
- **Rotating secrets:** rotating `JWT_*` signs everyone out (fine). Never rotate `SIGNING_SECRET` casually.
- **Cloudinary `raw` resource URLs:** PDF/DOC resources and assignment submissions upload with `resourceType: 'raw'` (25 MB for organizer resources, 10 MB for learner assignments) and are served from `/raw/upload/<publicId>` via `StoragePort.getPublicUrl(publicId, 'raw')`.
- **Known dependency advisory:** `zod` 3.x (`GHSA-mrhx-c7xc-m3w5`) has a memory-exhaustion advisory for oversized inputs. It is mitigated by the 100 kb JSON body limit and `.max()` array bounds; upgrading to zod 4 is deferred to a dedicated branch.
- **Database indexes:** after pulling the audit/perf pass, run `sync-indexes` to create the 7 new compound indexes across `workshops`, `registrations`, `quizattempts`, `certificates`, `communityposts`, `feedbacks`, and `aiconversations`.

## 6. Rollback
- **Render:** Deploys → previous healthy build → **Rollback to this deploy**.

## 7. Android APK Release (Bubblewrap TWA)

The repo includes a repeatable Bubblewrap Trusted Web Activity setup (`apps/android-twa/twa-manifest.json`, package ID `in.kalvivaayil.app`) and an automated GitHub Releases workflow (`.github/workflows/android-apk-release.yml`). Never commit any `.jks`, `.keystore`, `.b64`, or signing passwords to Git.

### A. One-time: replace the Vercel hostname placeholder
Replace `<YOUR_VERCEL_HOSTNAME>` in `apps/android-twa/twa-manifest.json` with your production Vercel hostname (for example `kalvi-vaayil.vercel.app`, no `https://`).

### B. One-time: generate the release keystore (PowerShell)
```powershell
keytool -genkeypair -v `
  -keystore android.keystore `
  -alias kalvi-release `
  -keyalg RSA `
  -keysize 2048 `
  -validity 10000
```

Extract the SHA-256 fingerprint for Digital Asset Links:
```powershell
keytool -list -v -keystore android.keystore -alias kalvi-release | Select-String "SHA256:"
```

Paste the colon-separated SHA-256 fingerprint into `apps/web/public/.well-known/assetlinks.json` (replacing `REPLACE_WITH_RELEASE_KEYSTORE_SHA256_FINGERPRINT`) and redeploy the web app. Verify `https://<YOUR_VERCEL_HOSTNAME>/.well-known/assetlinks.json` returns HTTP `200` with `Content-Type: application/json` and no redirect.

Encode the keystore to Base64 (store safely, do **not** commit):
```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes((Resolve-Path "android.keystore"))) | Set-Clipboard
```

### C. Add the 4 GitHub Secrets
In GitHub → **Settings → Secrets and variables → Actions**, add:
- `ANDROID_KEYSTORE_BASE64` — the clipboard value from step B
- `ANDROID_KEYSTORE_PASSWORD` — keystore password
- `ANDROID_KEY_ALIAS` — `kalvi-release`
- `ANDROID_KEY_PASSWORD` — key password

### D. Cut a release (`v2.0.0`)
```powershell
git tag v2.0.0
git push origin v2.0.0
```
GitHub Actions builds, signs, and attaches `kalvi-vaayil-android-v2.0.0.apk` to the GitHub Release automatically. To test without signing secrets or publishing a release, trigger **Actions → Android APK Release → Run workflow** with `dry_run` checked.
- **Vercel:** Deployments → previous production deployment → **Promote to Production**.
