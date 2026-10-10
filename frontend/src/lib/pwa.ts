/** Cache that holds the last-seen JSON for offline viewing; must match public/sw.js. */
const DATA_CACHE = 'sc-data-v1';

/** Registers the service worker in production builds only (dev uses Vite's module graph). */
export function registerServiceWorker(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => undefined);
  });
}

/** Removes cached financial data, e.g. on logout, so the next person on this device cannot see it. */
export async function clearOfflineData(): Promise<void> {
  try {
    if ('caches' in window) await caches.delete(DATA_CACHE);
    navigator.serviceWorker?.controller?.postMessage({ type: 'CLEAR_DATA' });
  } catch {
    // Storage may be unavailable (private mode); nothing to clear.
  }
}
