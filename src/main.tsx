import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App.tsx';
import { db, requestPersistentStorage } from './db/index.ts';
import './styles/index.css';
import { readSyncConfig } from './sync/config.ts';
import { startSync } from './sync/controller.ts';
import { ignoreStrayTaps } from './ui/strayTap.ts';

// Throws on a secret (service-role) key in the environment: the app refuses to start with one.
readSyncConfig(import.meta.env);

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');

ignoreStrayTaps(document);

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

void startSync(import.meta.env);

// Once there are bills to lose, ask the browser to keep them.
void db.bills.count().then((bills) => bills > 0 && requestPersistentStorage());
