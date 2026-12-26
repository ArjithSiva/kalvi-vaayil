/**
 * Behaviour that applies only when Kalvi Vaayil runs as an installed app. The mobile website keeps
 * pinch zoom, long-press menus, pull-to-refresh and browser autofill.
 */
export function isInstalledApp(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia?.('(display-mode: standalone)').matches === true ||
    window.matchMedia?.('(display-mode: fullscreen)').matches === true ||
    (window.navigator as { standalone?: boolean }).standalone === true
  );
}

/** Long press stays available where people need to select or paste. */
const SELECTABLE = 'input, textarea, [contenteditable="true"], pre, code, p, li, td';

/** Login forms carry this attribute so saved passwords keep working there. */
const AUTOFILL_ALLOWED = '[data-autofill="allow"]';

/**
 * Chrome on Android shows a password / card / address bar above the keyboard for fields it thinks
 * it can fill. It does not offer it on search fields, so plain text fields are presented as search
 * fields (styled back to look normal). Password fields are handled by PasswordInput.
 */
function quietField(el: Element): void {
  if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) return;
  if (el.closest(AUTOFILL_ALLOWED)) return;
  if (el.getAttribute('autocomplete') !== 'off') el.setAttribute('autocomplete', 'off');
  if (el instanceof HTMLTextAreaElement) return;
  const type = (el.getAttribute('type') ?? 'text').toLowerCase();
  if (!['text', 'email', 'tel', 'url'].includes(type)) return;
  if (type !== 'text' && !el.hasAttribute('inputmode')) el.setAttribute('inputmode', type);
  el.setAttribute('type', 'search');
}

function quietAll(root: ParentNode): void {
  root.querySelectorAll('input, textarea').forEach(quietField);
}

export function setupInstalledApp(): void {
  if (!isInstalledApp()) return;
  document.documentElement.classList.add('pwa');

  const viewport = document.querySelector('meta[name="viewport"]');
  if (viewport) {
    viewport.setAttribute(
      'content',
      `${viewport.getAttribute('content') ?? ''}, maximum-scale=1, user-scalable=no`,
    );
  }

  const block = (e: Event) => e.preventDefault();
  document.addEventListener('gesturestart', block, { passive: false });
  document.addEventListener(
    'touchmove',
    (e) => {
      if (e.touches.length > 1) e.preventDefault();
    },
    { passive: false },
  );
  document.addEventListener('contextmenu', (e) => {
    if (!(e.target instanceof Element) || !e.target.closest(SELECTABLE)) e.preventDefault();
  });
  document.addEventListener('dragstart', block);

  quietAll(document);
  // React puts the original type back when it re-renders a field, so watch that attribute too.
  new MutationObserver((records) => {
    for (const record of records) {
      if (record.type === 'attributes' && record.target instanceof Element) {
        quietField(record.target);
        continue;
      }
      record.addedNodes.forEach((node) => {
        if (node instanceof Element) {
          quietField(node);
          quietAll(node);
        }
      });
    }
  }).observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['type', 'autocomplete'],
  });
  // Catch a field again at the moment it is focused, in case a re-render reset it.
  document.addEventListener('focusin', (e) => {
    if (e.target instanceof Element) quietField(e.target);
  });
}

/** Removes the service worker and every cache, then loads the newest build. Sign-in is kept. */
export async function updateInstalledApp(): Promise<'offline' | void> {
  if (!navigator.onLine) return 'offline';
  try {
    const registrations = (await navigator.serviceWorker?.getRegistrations()) ?? [];
    await Promise.all(registrations.map((r) => r.unregister()));
    const keys = (await window.caches?.keys()) ?? [];
    await Promise.all(keys.map((k) => window.caches.delete(k)));
  } finally {
    window.location.reload();
  }
}
