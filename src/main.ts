import '@fontsource/fredoka/latin-600.css';
import '@fontsource/fredoka/latin-700.css';
import '@fontsource/nunito/latin-500.css';
import '@fontsource/nunito/latin-700.css';
import '@fontsource/nunito/latin-800.css';
import './styles.css';
import { loadSettings } from './settings';
import { App, showFatal } from './ui/app';
import { tt } from './ui/i18n';

addEventListener('error', (e) => showFatal(e.error ?? e.message));
addEventListener('unhandledrejection', (e) => showFatal(e.reason));

function registerServiceWorker(app: App): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  // Sandboxed frames (embeds, previews) cannot use service workers; that's fine.
  if (window.top !== window.self || location.protocol !== 'https:') return;
  navigator.serviceWorker.register('./sw.js').then((reg) => {
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      w?.addEventListener('statechange', () => {
        if (w.state === 'activated' && !navigator.serviceWorker.controller) app.toast(tt('toast.offline'));
      });
    });
  }).catch(() => undefined);
}

function start(hotData: unknown): void {
  try {
    const app = new App(loadSettings());
    app.boot(hotData);
    // hook for the end-to-end tests
    if (location.hash === '#e2e') (window as unknown as { __kg: App }).__kg = app;
    registerServiceWorker(app);
  } catch (err) {
    showFatal(err);
  }
}

const hot = window.claude?.hot;
if (hot?.ready) hot.ready(start);
else start(hot?.data ?? null);
