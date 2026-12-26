import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/tokens.css';
import './styles/global.css';
import './i18n.js';
import { App } from './App.js';
import { applyAccessibility } from './lib/accessibility.js';
import { setupInstalledApp } from './lib/pwaNative.js';

applyAccessibility();
setupInstalledApp();

// Ported from EduMind AI: single guarded reload on stale-chunk preload error after a new deploy
window.addEventListener('vite:preloadError', () => {
  const key = 'kv-preload-reloaded';
  if (!window.sessionStorage.getItem(key)) {
    window.sessionStorage.setItem(key, '1');
    window.location.reload();
  }
});

// Register service worker in production for installable PWA + offline shell
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => undefined);
  });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
