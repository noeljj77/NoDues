import type { SupabaseClient } from '@supabase/supabase-js';
import { RemoteError, type RemoteErrorKind, type SyncRemote } from './remote.ts';
import type { RemoteKey, RemoteRow, RemoteTable } from './rows.ts';

const BUCKET = 'bill-photos';
const IN_LIMIT = 100;

const CONFLICT: Record<RemoteTable, string> = {
  people: 'id',
  bills: 'id',
  bill_lines: 'id',
  bill_people: 'bill_id,person_id',
  assignments: 'line_id,person_id',
  photos: 'id',
};

interface ErrorLike {
  message?: string;
  code?: string;
  status?: number;
  statusCode?: string | number;
}

/** Sorts a Supabase failure into offline (try later), auth (sign in again) or rejected. */
export function classify(error: ErrorLike, status?: number): RemoteErrorKind {
  const code = status ?? Number(error.status ?? error.statusCode ?? 0);
  const message = error.message ?? '';
  if (
    code === 401 ||
    error.code === 'PGRST301' ||
    error.code === 'PGRST303' ||
    /jwt/i.test(message)
  ) {
    return 'auth';
  }
  if (
    !code ||
    code >= 500 ||
    code === 408 ||
    code === 429 ||
    /fetch|network|load failed/i.test(message)
  ) {
    return 'offline';
  }
  return 'rejected';
}

function fail(error: ErrorLike, status?: number): never {
  throw new RemoteError(classify(error, status), error.message ?? 'The account didn’t answer.');
}

function chunks<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** Runs a Supabase call, turning a thrown network error into an `offline` RemoteError. */
async function attempt<T>(call: () => PromiseLike<T>): Promise<T> {
  try {
    return await call();
  } catch (error) {
    if (error instanceof RemoteError) throw error;
    throw new RemoteError('offline', error instanceof Error ? error.message : 'No connection.');
  }
}

/** The account's database and photo bucket, through Supabase with the signed-in user's session. */
export function supabaseRemote(client: SupabaseClient, userId: string): SyncRemote {
  return {
    userId,

    async upsert(table: RemoteTable, rows: RemoteRow[]) {
      const { error, status } = await attempt(() =>
        client.from(table).upsert(rows, { onConflict: CONFLICT[table] }),
      );
      if (error) fail(error, status);
    },

    async markDeleted(table: RemoteTable, keys: RemoteKey[]) {
      const now = new Date().toISOString();
      const [first, second] = CONFLICT[table].split(',') as [string, string | undefined];
      // Group by the first key column, so each request marks many rows.
      const groups = new Map<string, string[]>();
      for (const key of keys) {
        const head = second ? (key[first] ?? '') : '';
        const value = (second ? key[second] : key[first]) ?? '';
        groups.set(head, [...(groups.get(head) ?? []), value]);
      }
      for (const [head, values] of groups) {
        for (const part of chunks(values, IN_LIMIT)) {
          let query = client.from(table).update({ deleted_at: now }).is('deleted_at', null);
          query = second ? query.eq(first, head).in(second, part) : query.in(first, part);
          const { error, status } = await attempt(() => query);
          if (error) fail(error, status);
        }
      }
    },

    async changedSince(table: RemoteTable, since: string | null, limit: number) {
      let query = client.from(table).select('*').order('changed_at').limit(limit);
      if (since) query = query.gt('changed_at', since);
      const { data, error, status } = await attempt(() => query);
      if (error) fail(error, status);
      return data as RemoteRow[];
    },

    async putPhoto(path: string, bytes: ArrayBuffer, type: string) {
      const { error } = await attempt(() =>
        client.storage.from(BUCKET).upload(path, bytes, { contentType: type, upsert: true }),
      );
      if (error) fail(error);
    },

    async getPhoto(path: string) {
      const { data, error } = await attempt(() => client.storage.from(BUCKET).download(path));
      if (error) {
        const kind = classify(error);
        // A photo that isn't there (never backed up, or removed) is simply missing.
        if (kind === 'rejected') return null;
        fail(error);
      }
      return data.arrayBuffer();
    },

    async removePhotos(paths: string[]) {
      for (const part of chunks(paths, IN_LIMIT)) {
        const { error } = await attempt(() => client.storage.from(BUCKET).remove(part));
        if (error) fail(error);
      }
    },

    async removeAllPhotos() {
      for (;;) {
        const { data, error } = await attempt(() =>
          client.storage.from(BUCKET).list(userId, { limit: IN_LIMIT }),
        );
        if (error) fail(error);
        if (data.length === 0) break;
        await this.removePhotos(data.map((f) => `${userId}/${f.name}`));
      }
      const { error, status } = await attempt(() =>
        client.from('photos').delete().not('id', 'is', null),
      );
      if (error) fail(error, status);
    },
  };
}
