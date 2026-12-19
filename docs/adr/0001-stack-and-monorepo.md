# ADR 0001: Stack and Monorepo

- **Status:** Accepted (Phase 0)
- **Context:** Kalvi Vaayil v2 is a clean rebuild of a bilingual (English/Tamil) workshop and learning platform, designed to be portable and showcase horizontal scalability.
- **Decision:**
  - `pnpm` workspace monorepo (`apps/web`, `apps/api`, `packages/contracts`, `packages/i18n`, `packages/config`).
  - `apps/web`: React 19, Vite, TypeScript strict, PWA, TanStack Query v5.
  - `apps/api`: Node 22, TypeScript strict, Express 5.
  - `packages/contracts`: Zod schemas shared between web and api, generating OpenAPI 3.1.
  - `packages/i18n`: `en.json` and `ta.json` with a CI parity checker.
- **Consequences:** Single source of truth for validation and types; zero schema drift between client and server; `./legacy` remains untouched as read-only reference.
