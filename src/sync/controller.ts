import type { Session, SupabaseClient } from '@supabase/supabase-js';
import { liveQuery } from 'dexie';
import { useSyncExternalStore } from 'react';
import { db, syncDb } from '../db/index.ts';
import { setCurrentOwnerId } from '../db/schema.ts';
import { readSyncConfig, type SyncConfig } from './config.ts';
import {
  adoptLocalRows,
  clearLocalData,
  pendingCount,
  refusedCount,
  setPhotoBackup,
  syncOnce,
} from './engine.ts';
import { onLocalChange } from './outbox.ts';
import { RemoteError, type SyncRemote } from './remote.ts';

export interface Account {
  userId: string;
  email: string | null;
}

/**
 * - `idle`: up to date as of `lastSyncedAt`, or nothing to do.
 * - `offline`: changes wait for a connection.
 * - `needs-sign-in`: the sign-in expired; changes wait until you sign in again.
 * - `error`: something else went wrong; see `error`.
 */
export type SyncPhase = 'idle' | 'syncing' | 'offline' | 'needs-sign-in' | 'error';

export interface SyncState {
  /** False when this copy of NoDues was built without an account server. */
  available: boolean;
  account: Account | null;
  phase: SyncPhase;
  /** Changes on this phone not yet in the account. */
  pending: number;
  /** Of those, how many the account refused. */
  refused: number;
  lastSyncedAt: string | null;
  backupPhotos: boolean;
  error: string | null;
  /** Why the last sign-in was turned away, such as a different account with changes unsent. */
  signInNotice: string | null;
}

const ACCOUNT_KEY = 'sync.account';
const BACKUP_KEY = 'sync.backupPhotos';
const LAST_SYNC_KEY = 'sync.lastSyncedAt';
const REDIRECT_PATH = '/settings/account';
const DEBOUNCE_MS = 1500;
const POLL_MS = 5 * 60_000;

let config: SyncConfig | null = null;
let state: SyncState = {
  available: false,
  account: null,
  phase: 'idle',
  pending: 0,
  refused: 0,
  lastSyncedAt: null,
  backupPhotos: false,
  error: null,
  signInNotice: null,
};
const listeners = new Set<() => void>();

function update(changes: Partial<SyncState>) {
  state = { ...state, ...changes };
  for (const l of listeners) l();
}

/** The sync state right now. */
export const currentSyncState = (): SyncState => state;

/** The sync state, for screens. */
export function useSyncState(): SyncState {
  return useSyncExternalStore((l) => {
    listeners.add(l);
    return () => listeners.delete(l);
  }, currentSyncState);
}

let clientPromise: Promise<SupabaseClient> | null = null;

/** The Supabase client, loaded on first need so the app starts without it. */
function client(): Promise<SupabaseClient> {
  if (!config) return Promise.reject(new Error('Sync isn’t set up in this copy of NoDues.'));
  const { url, anonKey } = config;
  clientPromise ??= import('@supabase/supabase-js').then(({ createClient }) => {
    const c = createClient(url, anonKey, {
      auth: {
        flowType: 'pkce',
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        storageKey: 'nodues-auth',
      },
    });
    c.auth.onAuthStateChange((event, session) => {
      // Supabase asks that its calls not be awaited inside this callback.
      setTimeout(() => void onSession(event, session), 0);
    });
    return c;
  });
  return clientPromise;
}

async function setting<T>(key: string): Promise<T | undefined> {
  return (await syncDb.settings.get(key))?.value as T | undefined;
}

let running: Promise<void> | null = null;
let again = false;
/** Read through a function: a sync started meanwhile sets it, which narrowing can't see. */
const rerun = () => again;

let timer: ReturnType<typeof setTimeout> | undefined;
let adopting: Promise<boolean> | null = null;

/** Takes a session from Supabase: a new sign-in adopts this phone's rows into the account. */
async function onSession(event: string, session: Session | null) {
  const user = session?.user;
  if (!user) {
    if (state.account && (event === 'SIGNED_OUT' || event === 'INITIAL_SESSION')) {
      update({ phase: 'needs-sign-in' });
    }
    return;
  }
  if (state.account?.userId === user.id) {
    if (state.phase === 'needs-sign-in') update({ phase: 'idle', signInNotice: null });
    if (event === 'SIGNED_IN' || event === 'INITIAL_SESSION') scheduleSync(0);
    return;
  }
  adopting ??= (async () => {
    const previous = state.account;
    if (previous) {
      // Another account's rows never mix with this one's. A sync still running for the old
      // account finishes first, so nothing it writes is left behind to be adopted.
      clearTimeout(timer);
      await running;
      if ((await pendingCount(db)) > 0) {
        // Clearing would lose changes the old account never got: refuse the new one.
        const c = await client();
        await c.auth.signOut({ scope: 'local' });
        update({
          phase: 'needs-sign-in',
          signInNotice: `Sign in as ${previous.email ?? 'the account you used before'}. This iPhone has changes that haven’t reached it yet.`,
        });
        return false;
      }
      await clearLocalData(syncDb);
    }
    const account: Account = { userId: user.id, email: user.email ?? null };
    await adoptLocalRows(db, user.id);
    await syncDb.settings.put({ key: ACCOUNT_KEY, value: account });
    setCurrentOwnerId(user.id);
    // Settings were cleared with the old account's rows: photo backup starts off again.
    update({
      account,
      phase: 'idle',
      error: null,
      signInNotice: null,
      backupPhotos: false,
      lastSyncedAt: null,
    });
    return true;
  })().finally(() => (adopting = null));
  if (await adopting) scheduleSync(0);
}

async function remote(): Promise<SyncRemote | null> {
  if (!state.account) return null;
  const c = await client();
  const { data } = await c.auth.getSession();
  if (data.session?.user.id !== state.account.userId) return null;
  const { supabaseRemote } = await import('./supabaseRemote.ts');
  return supabaseRemote(c, state.account.userId);
}

/** Syncs now, or right after the sync already running. */
export async function syncNow(): Promise<void> {
  if (!state.account) return;
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    do {
      again = false;
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        update({ phase: 'offline' });
        return;
      }
      try {
        const r = await remote();
        if (!r) {
          update({ phase: 'needs-sign-in' });
          return;
        }
        update({ phase: 'syncing', error: null });
        await syncOnce({ db, raw: syncDb }, r, { backupPhotos: state.backupPhotos });
        const at = new Date().toISOString();
        await syncDb.settings.put({ key: LAST_SYNC_KEY, value: at });
        update({ phase: 'idle', lastSyncedAt: at });
      } catch (error) {
        if (error instanceof RemoteError && error.kind === 'offline') update({ phase: 'offline' });
        else if (error instanceof RemoteError && error.kind === 'auth') {
          update({ phase: 'needs-sign-in' });
        } else {
          update({
            phase: 'error',
            error: error instanceof Error ? error.message : 'Sync stopped.',
          });
        }
        return;
      }
    } while (rerun());
  })().finally(() => (running = null));
  return running;
}

function scheduleSync(delay = DEBOUNCE_MS) {
  if (!state.account) return;
  clearTimeout(timer);
  timer = setTimeout(() => void syncNow(), delay);
}

/**
 * Starts sync when the app opens: reads the account settings (refusing a secret key), and if
 * someone is signed in, syncs now, after every change, when the phone comes back online and
 * when the app is opened again.
 */
export async function startSync(env: Record<string, unknown>): Promise<void> {
  config = readSyncConfig(env);
  update({ available: config !== null });
  if (!config) return;

  liveQuery(() => Promise.all([pendingCount(db), refusedCount(db)])).subscribe({
    next: ([pending, refused]) => {
      update({ pending, refused });
    },
  });
  const [account, backupPhotos, lastSyncedAt] = await Promise.all([
    setting<Account>(ACCOUNT_KEY),
    setting<boolean>(BACKUP_KEY),
    setting<string>(LAST_SYNC_KEY),
  ]);
  if (account) setCurrentOwnerId(account.userId);
  update({
    account: account ?? null,
    backupPhotos: backupPhotos === true,
    lastSyncedAt: lastSyncedAt ?? null,
  });

  onLocalChange(() => {
    scheduleSync();
  });
  window.addEventListener('online', () => {
    scheduleSync(0);
  });
  window.addEventListener('offline', () => {
    update({ phase: 'offline' });
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') scheduleSync(0);
  });
  setInterval(() => {
    if (document.visibilityState === 'visible') scheduleSync(0);
  }, POLL_MS);

  // Signed in, or coming back from Google's sign-in page: load Supabase to pick up the session.
  const returning = location.pathname === REDIRECT_PATH && /[?&]code=/.test(location.search);
  if (account || returning) await client();
}

/** Why a sign-in step failed, in words for the screen. */
export class SignInError extends Error {}

function signInProblem(error: { message?: string; status?: number } | null, fallback: string) {
  if (!error) return;
  if (!navigator.onLine || /fetch|network/i.test(error.message ?? '')) {
    throw new SignInError('You’re offline. Connect to the internet to sign in.');
  }
  if (error.status === 429) throw new SignInError('Too many tries. Wait a minute and try again.');
  throw new SignInError(fallback);
}

/** Emails a 6-digit sign-in code. */
export async function sendEmailCode(email: string): Promise<void> {
  const c = await client();
  const { error } = await c.auth.signInWithOtp({ email, options: { shouldCreateUser: true } });
  signInProblem(error, 'That code couldn’t be sent. Check the email address and try again.');
}

/** Signs in with the code from the email. */
export async function verifyEmailCode(email: string, code: string): Promise<void> {
  const c = await client();
  const { data, error } = await c.auth.verifyOtp({ email, token: code, type: 'email' });
  signInProblem(error, 'That code didn’t work. Check it, or send a new one.');
  await onSession('SIGNED_IN', data.session);
}

/** Leaves for Google's sign-in page, which comes back to the Account screen. */
export async function signInWithGoogle(): Promise<void> {
  const c = await client();
  const { error } = await c.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: `${location.origin}${REDIRECT_PATH}` },
  });
  signInProblem(error, 'Google sign-in isn’t available right now.');
}

/**
 * Signs out and empties this phone; everything synced stays in the account. Unless `force`,
 * first tries to send waiting changes, and stops if any are still unsent: it returns how many.
 */
export async function signOut({ force = false } = {}): Promise<number> {
  if (!force) {
    await syncNow();
    const unsent = await pendingCount(db);
    if (unsent > 0) return unsent;
  }
  const c = await client();
  await c.auth.signOut({ scope: 'local' });
  // Let a sync already under way finish, so none of its rows land after the phone is emptied.
  clearTimeout(timer);
  await running;
  await clearLocalData(syncDb);
  setCurrentOwnerId(null);
  update({
    account: null,
    phase: 'idle',
    backupPhotos: false,
    lastSyncedAt: null,
    error: null,
    signInNotice: null,
  });
  return 0;
}

/** Turns photo backup on or off. Turning it off removes backed-up photos from the account. */
export async function setBackupPhotos(on: boolean): Promise<void> {
  if (!on) {
    const r = await remote().catch(() => null);
    if (!r || !navigator.onLine) {
      throw new SignInError('Connect to the internet to remove your photos from your account.');
    }
    try {
      await setPhotoBackup(db, r, false);
    } catch {
      throw new SignInError('Your photos couldn’t be removed. Try again in a moment.');
    }
  } else {
    await setPhotoBackup(db, null, true);
  }
  await syncDb.settings.put({ key: BACKUP_KEY, value: on });
  update({ backupPhotos: on });
  scheduleSync(0);
}
