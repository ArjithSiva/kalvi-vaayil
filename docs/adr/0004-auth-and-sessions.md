# ADR 0004: Authentication, Sessions, and Authorization

- **Status:** Accepted (Phase 0)
- **Context:** v1 used 7-day unrevocable JWTs in `localStorage`, hardcoded `admin123` credentials, and scattered role checks.
- **Decision:**
  - Short-lived access JWT (15 min) + rotating refresh token with reuse detection stored hashed in a `sessions` collection.
  - Because `apps/web` (Vercel) and `apps/api` (Render) run on separate free domains initially, deliver tokens via `Authorization: Bearer` (with `COOKIE_DOMAIN` support ready when a custom domain is added).
  - Passwords hashed with Argon2id (or bcrypt cost >= 12); policy-based RBAC (CASL) instead of inline `if (role === ...)` checks.
  - First admin bootstrapped from `ADMIN_EMAIL` / `ADMIN_PASSWORD` env vars on first boot only (`mustChangePassword: true`).
- **Consequences:** Instant session revocation ("log out everywhere", password change) and zero hardcoded credentials.
