# EduMind AI → Kalvi Vaayil v2 Fluid UX Comparison

Source inspected: `D:\Project\edumind-ai` (`packages/ui-kit/motion.js`, `packages/ui-kit/tokens.css`, `client/src/App.jsx`, `client/src/main.jsx`).

| Dimension | EduMind AI | Kalvi Vaayil v2 (Action) |
|---|---|---|
| **Page / Route Transitions** | `framer-motion` `pageMotion`: `opacity: 0, y: 8` → `1, 0` (`0.28s`, `cubic-bezier(0.22, 1, 0.36, 1)`) | **Port feel + upgrade:** Same easing & distance via CSS View Transitions + lightweight `<AnimatedContent>` (no heavy runtime bloat). |
| **List / Scroll Reveals** | `listMotion` (`staggerChildren: 0.045`) + `itemMotion` (`y: 10`, `0.3s`) | **Port + React Bits style:** Reusable `<AnimatedContent>` with `IntersectionObserver`, `distance`, `direction`, `delay`, `duration`, compositor-only (`transform`, `opacity`). |
| **Reduced Motion** | Implicit | **Upgrade:** All animations opt-in inside `@media (prefers-reduced-motion: no-preference)`. |
| **Lazy Chunks & Suspense** | `lazy()` routes with `<Skeleton rows={5} />` fallback | **Port:** Route-shaped skeletons; no full-screen spinner during navigation. |
| **Stale Chunk Recovery** | `vite:preloadError` listener with single `sessionStorage` reload guard | **Port:** Add the exact same guard to `apps/web/src/main.tsx`. |
| **Data Layer & Cache** | React Context providers (`AuthProvider`, `ModelsProvider`) | **Upgrade:** TanStack Query v5 (`staleTime`, `keepPreviousData`, optimistic mutations). |
| **Design System** | Navy/blue tokens (`--brand: #2f5bea`) | **Replace:** Approved **Direction A: Olai (ஓலை)** palette (`design/tokens.css`) — zero violet/indigo/purple/magenta. |
| **Mobile Navigation** | Responsive layout | **Upgrade:** Bottom tab bar + "More" sheet, `100dvh`, safe-area insets, 44 px targets. |
| **Fonts & i18n** | English-focused | **Upgrade:** `Noto Serif Tamil` + `Noto Sans Tamil`, full EN/TA parity enforced in CI. |
