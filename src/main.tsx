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

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
