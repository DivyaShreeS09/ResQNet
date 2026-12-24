/// <reference types="vite/client" />
import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import './lib/theme';
import App from './App.tsx';
import { savedLang, setLang } from './lib/i18n';
import { startValidation } from './lib/validation';
import './index.css';

startValidation();
const show = () => createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
void setLang(savedLang()).catch(() => setLang('en')).then(show);   // English if the other language cannot be fetched

// Offline opening of the app; built files only, so development is never served from a cache.
if (import.meta.env.PROD && 'serviceWorker' in navigator) void navigator.serviceWorker.register('/sw.js').catch(() => {});
