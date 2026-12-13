import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import './styles/globals.css';
import { translate, type Language } from './i18n/messages';

// Fail loudly during bootstrap if required env vars are missing so we don't
// ship a silently broken bundle to production. env.ts throws at import time,
// but Vite/ESM hoists imports before the try/catch below can run, so we do an
// explicit sync check here against import.meta.env.
const required = [
  'VITE_APPWRITE_PROJECT_ID',
  'VITE_APPWRITE_DATABASE_ID',
  'VITE_APPWRITE_BUCKET_ID',
];
const demoMode = import.meta.env.DEV && import.meta.env.VITE_DEMO_MODE === 'true';
const missing = demoMode ? [] : required.filter((k) => !import.meta.env[k]);

function renderFatal(message: string) {
  const root = document.getElementById('root');
  if (!root) return;
  root.innerHTML =
    '<div style="font-family:system-ui,-apple-system,sans-serif;padding:24px;line-height:1.6;color:#111;max-width:32rem;margin:0 auto">' +
    `<h1 style="font-size:16px;margin:0 0 8px">${translate(initialLanguage, '配置缺失')}</h1>` +
    '<p style="font-size:13px;color:#666;margin:0 0 12px">' +
    message +
    '</p>' +
    `<p style="font-size:12px;color:#888;margin:0">${translate(initialLanguage, '请检查 .env 或 GitHub Actions Secrets。')}</p>` +
    '</div>';
}

let initialLanguage: Language = navigator.language.toLowerCase().startsWith('zh') ? 'zh' : 'en';
try {
  const savedLanguage = localStorage.getItem('m1:language:v1:last');
  if (savedLanguage === 'zh' || savedLanguage === 'en') initialLanguage = savedLanguage;
} catch { /* The app remains usable when local storage is unavailable. */ }

if (missing.length > 0) {
  renderFatal(translate(initialLanguage, '缺少环境变量: {names}', { names: missing.join(', ') }));
  throw new Error(`Missing required env: ${missing.join(', ')}`);
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', (event) => {
    try {
      const key = 'm1:preload-reload-at';
      const last = Number(sessionStorage.getItem(key) || '0');
      // Only preventDefault when we actually reload; otherwise let lazyWithRetry retry cleanly.
      if (Date.now() - last < 15_000) return;
      sessionStorage.setItem(key, String(Date.now()));
    } catch {
      // Proceed even if sessionStorage is unavailable.
    }
    event.preventDefault();
    window.location.reload();
  });
}

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    const base = import.meta.env.BASE_URL || '/';
    navigator.serviceWorker
      .register(`${base}sw.js`, { scope: base, updateViaCache: 'none' })
      .catch(() => {
        // Non-fatal: app functions normally even if SW registration is blocked.
      });
  });
}
