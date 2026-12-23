/**
 * Registers the service worker in production builds only. In dev, Vite's
 * HMR and a caching SW fight each other, so we skip it.
 */
export function registerServiceWorker(notify: (msg: string) => void): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  window.addEventListener('load', async () => {
    try {
      const reg = await navigator.serviceWorker.register('./sw.js', { scope: './' });
      reg.addEventListener('updatefound', () => {
        const w = reg.installing;
        w?.addEventListener('statechange', () => {
          if (w.state === 'installed' && navigator.serviceWorker.controller) notify('Driftline update ready — it will apply on next launch.');
        });
      });
    } catch (err) {
      console.warn('Service worker registration failed', err);
    }
  });
}
