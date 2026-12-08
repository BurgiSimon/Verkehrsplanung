import '@fontsource/fredoka/latin-600.css';
import '@fontsource/fredoka/latin-700.css';
import '@fontsource/nunito/latin-500.css';
import '@fontsource/nunito/latin-700.css';
import '@fontsource/nunito/latin-800.css';
import './styles.css';
import { loadSettings } from './settings';
import { App, showFatal } from './ui/app';
import { tt } from './ui/i18n';
import type { ToastPrio } from './ui/toasts';

addEventListener('error', (e) => showFatal(e.error ?? e.message));
addEventListener('unhandledrejection', (e) => showFatal(e.reason));

const UPDATE_CHECK_MS = 60 * 60 * 1000;

/** Shows a toast once the player is free: tab visible, no dialog open, no other toast. Never behind the error screen. */
function toastWhenIdle(app: App, key: string, ms?: number, prio?: ToastPrio): void {
  const busy = () => document.hidden || app.dialogOpen || !!document.querySelector('#toast .toast.show');
  const attempt = () => { if (app.halted) return; if (busy()) setTimeout(attempt, 1500); else app.toast(tt(key), ms, prio); };
  attempt();
}

function registerServiceWorker(app: App): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator) || !('caches' in window)) return;
  // Sandboxed frames (embeds, previews) cannot use service workers; that's fine.
  if (window.top !== window.self || !window.isSecureContext) return;
  // The single-file build drops the manifest link and has no sw.js next to it.
  if (!document.querySelector('link[rel="manifest"]')) return;
  const sw = navigator.serviceWorker;
  const hadController = !!sw.controller;
  // A worker takes over only once its cache is complete; when it is fully active, older
  // caches are gone. If its cache holds the script running here, this tab is up to date,
  // and on the first visit that means "works offline". If not, a newer version was
  // deployed meanwhile and starts on the next launch.
  const check = () => caches.match(import.meta.url).then((hit) => {
    if (!hit) toastWhenIdle(app, 'toast.update', 6000);
    // a passing note: anything the player does next replaces it
    else if (!hadController) toastWhenIdle(app, 'toast.offline', undefined, 'low');
  }, () => undefined);
  sw.addEventListener('controllerchange', () => {
    const w = sw.controller;
    if (w?.state === 'activated') void check();
    else w?.addEventListener('statechange', () => { if (w.state === 'activated') void check(); });
  });
  // updateViaCache 'none': the browser always asks the server for a new sw.js
  const register = () => sw.register('./sw.js', { updateViaCache: 'none' }).then((reg) => {
    // Tabs and installed apps can stay open for days: look for a new version on return.
    let checked = Date.now();
    document.addEventListener('visibilitychange', () => {
      if (document.hidden || Date.now() - checked < UPDATE_CHECK_MS) return;
      checked = Date.now();
      reg.update().catch(() => undefined);
    });
  }).catch(() => undefined);
  // after the page has loaded, so these downloads do not compete with the game's own
  if (document.readyState === 'complete') register();
  else addEventListener('load', register, { once: true });
}

function start(hotData: unknown): void {
  try {
    const app = new App(loadSettings(hotData));
    app.boot(hotData);
    // hook for the end-to-end tests
    if (location.hash.startsWith('#e2e')) (window as unknown as { __kg: App }).__kg = app;
    registerServiceWorker(app);
  } catch (err) {
    showFatal(err);
  }
}

const hot = window.claude?.hot;
if (hot?.ready) hot.ready(start);
else start(hot?.data ?? null);
