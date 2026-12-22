import 'fake-indexeddb/auto';
import { Dexie } from 'dexie';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as BillsModule from '../db/bills.ts';
import type * as DbModule from '../db/index.ts';
import type * as ControllerModule from './controller.ts';
import type { MemoryServer } from './memoryRemote.ts';

type FakeSession = { user: { id: string; email: string } } | null;
type AuthListener = (event: string, session: FakeSession) => void;

/** A stand-in for Supabase Auth: one session at a time, events like the real client's. */
const fake = vi.hoisted(() => {
  const f = {
    session: null as FakeSession,
    sessionError: null as { name: string; message: string } | null,
    listeners: [] as AuthListener[],
    server: null as MemoryServer | null,
    emit(event: string, session: FakeSession) {
      for (const l of f.listeners) l(event, session);
    },
    client: {
      auth: {
        onAuthStateChange(listener: AuthListener) {
          f.listeners.push(listener);
          return { data: { subscription: { unsubscribe() {} } } };
        },
        getSession: () =>
          Promise.resolve({
            data: { session: f.sessionError ? null : f.session },
            error: f.sessionError,
          }),
        signOut() {
          f.session = null;
          f.emit('SIGNED_OUT', null);
          return Promise.resolve({ error: null });
        },
        verifyOtp({ email }: { email: string }) {
          const session = { user: { id: idFor(email), email } };
          f.session = session;
          f.emit('SIGNED_IN', session);
          return Promise.resolve({ data: { session }, error: null });
        },
      },
    },
  };
  /** A fixed user id per email, like a real account. */
  function idFor(email: string) {
    return email.startsWith('a')
      ? 'aaaaaaaa-0000-4000-8000-000000000001'
      : 'bbbbbbbb-0000-4000-8000-000000000001';
  }
  return f;
});

vi.mock('@supabase/supabase-js', () => ({ createClient: () => fake.client }));
vi.mock('./supabaseRemote.ts', () => ({
  supabaseRemote: (_client: unknown, userId: string) => {
    if (!fake.server) throw new Error('No server');
    return fake.server.remoteFor(userId);
  },
}));

const noop = () => {};
vi.stubGlobal('navigator', { onLine: true });
vi.stubGlobal('window', { addEventListener: noop });
vi.stubGlobal('document', { addEventListener: noop, visibilityState: 'hidden' });
vi.stubGlobal('location', { pathname: '/', search: '', origin: 'http://localhost' });

type Controller = typeof ControllerModule;
type Dbs = typeof DbModule;
type Bills = typeof BillsModule;

let sync: Controller;
let dbs: Dbs;
let bills: Bills;
let server: MemoryServer;

beforeEach(async () => {
  vi.resetModules();
  // Loaded after the reset, so its errors are the same RemoteError the controller checks for.
  const { MemoryServer } = await import('./memoryRemote.ts');
  server = new MemoryServer();
  fake.server = server;
  fake.session = null;
  fake.listeners = [];
  dbs = await import('../db/index.ts');
  bills = await import('../db/bills.ts');
  sync = await import('./controller.ts');
  await sync.startSync({ VITE_SUPABASE_URL: 'http://db.test', VITE_SUPABASE_ANON_KEY: 'anon' });
});

afterEach(async () => {
  await sync.signOut({ force: true });
  dbs.db.close();
  dbs.syncDb.close();
  await Dexie.delete('nodues');
});

/** Waits for the controller to settle: signed in as `email`, nothing running, nothing unsent. */
async function settled(email: string) {
  await vi.waitFor(() => {
    const s = sync.currentSyncState();
    expect(s.account?.email).toBe(email);
    expect(s.phase).toBe('idle');
    expect(s.pending).toBe(0);
  });
}

/** The sign-in expires, as when a refresh token is revoked. */
async function expire() {
  fake.session = null;
  fake.emit('SIGNED_OUT', null);
  await vi.waitFor(() => {
    expect(sync.currentSyncState().phase).toBe('needs-sign-in');
  });
}

describe('sync controller', () => {
  it('starts photo backup off for a different account signing in on the same phone', async () => {
    await sync.verifyEmailCode('a@example.test', '123456');
    await settled('a@example.test');
    await sync.setBackupPhotos(true);
    expect(sync.currentSyncState().backupPhotos).toBe(true);
    await settled('a@example.test');

    await expire();
    await sync.verifyEmailCode('b@example.test', '123456');
    await settled('b@example.test');
    expect(sync.currentSyncState().backupPhotos).toBe(false);
  });

  it('turns away a different account while the first one has unsent changes', async () => {
    await sync.verifyEmailCode('a@example.test', '123456');
    await settled('a@example.test');
    server.offline = true;
    await bills.createDraftBill(dbs.db);
    await expire();

    await sync.verifyEmailCode('b@example.test', '123456');
    await vi.waitFor(() => {
      expect(sync.currentSyncState().signInNotice).toMatch(/Sign in as a@example\.test/);
    });
    // Let the refused session's sign-out event arrive, as it would long before anyone retries.
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(sync.currentSyncState().account?.email).toBe('a@example.test');
    expect(fake.session).toBeNull();
    expect(await dbs.db.bills.count()).toBe(1);
    expect(await dbs.db.outbox.count()).toBeGreaterThan(0);

    // Signing back in to the right account clears the notice and sends the changes.
    server.offline = false;
    await sync.verifyEmailCode('a@example.test', '123456');
    await settled('a@example.test');
    expect(sync.currentSyncState().signInNotice).toBeNull();
    expect(server.live('bills')).toHaveLength(1);
  });

  it('lets a sync under way finish before signing out empties the phone', async () => {
    await sync.verifyEmailCode('a@example.test', '123456');
    await settled('a@example.test');
    let release = noop;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.beforeUpsert = () => gate;
    await bills.createDraftBill(dbs.db);
    const syncing = sync.syncNow();

    const out = sync.signOut({ force: true });
    setTimeout(release, 50);
    await out;
    await syncing;

    // Nothing the sync pulled after the phone was emptied is left to join the next account.
    expect(await dbs.db.bills.count()).toBe(0);
    expect(await dbs.db.people.count()).toBe(0);
    expect(sync.currentSyncState().account).toBeNull();
  });
});
