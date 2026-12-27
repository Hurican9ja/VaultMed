import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { initFont } from './lib/fonts';
import { initTextSize, initTheme } from './lib/theme';
import './index.css';

initTheme();
initTextSize();
initFont();

// Ask browser to keep pinned offline medical records safe from automatic storage eviction
if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
  void navigator.storage.persist().catch(() => {});
}

// Keep installed PWAs and open tabs fresh when a new Service Worker deploys
if (import.meta.env.PROD && typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
  const hadController = Boolean(navigator.serviceWorker.controller);
  let reloadingForUpdate = false;

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloadingForUpdate) return;
    if (window.location.pathname.startsWith('/upload')) return;
    if (document.querySelector('[role="dialog"]')) return;
    reloadingForUpdate = true;
    window.location.reload();
  });

  const checkForSwUpdate = () => {
    void navigator.serviceWorker
      .getRegistration()
      .then((reg) => reg?.update())
      .catch(() => {});
  };

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      checkForSwUpdate();
    }
  });

  window.addEventListener('online', checkForSwUpdate);
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
