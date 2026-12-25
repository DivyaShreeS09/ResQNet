/// <reference types="vite/client" />
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './lib/prefs';
import App from './App.tsx';
import { savedLang, setLang } from './lib/i18n';
import { watchFaults } from './lib/diagnostics';
import { startValidation } from './lib/validation';
import './index.css';

watchFaults();
startValidation();
const show = () =>
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
void setLang(savedLang())
  .catch(() => setLang('en'))
  .then(show); // English if the other language cannot be fetched

// Offline opening of the app; built files only, so development is never served from a cache.
if (import.meta.env.PROD && 'serviceWorker' in navigator)
  void navigator.serviceWorker.register('/sw.js').catch(() => {});
