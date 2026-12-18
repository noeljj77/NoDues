import { RemoteError, type SyncRemote } from './remote.ts';
import type { RemoteKey, RemoteRow, RemoteTable } from './rows.ts';

const KEYS: Record<RemoteTable, string[]> = {
  people: ['id'],
  bills: ['id'],
  bill_lines: ['id'],
  bill_people: ['bill_id', 'person_id'],
  assignments: ['line_id', 'person_id'],
  photos: ['id'],
};

/** Which table a row must find its parent in, as the real database's foreign keys require. */
const PARENTS: Partial<Record<RemoteTable, [string, RemoteTable][]>> = {
  bills: [['payer_person_id', 'people']],
  bill_lines: [['bill_id', 'bills']],
  bill_people: [
    ['bill_id', 'bills'],
    ['person_id', 'people'],
  ],
  assignments: [
    ['bill_id', 'bills'],
    ['line_id', 'bill_lines'],
    ['person_id', 'people'],
  ],
  photos: [['bill_id', 'bills']],
};

const keyOf = (table: RemoteTable, row: RemoteRow) =>
  KEYS[table].map((c) => String(row[c])).join('|');

/**
 * An account server in memory, for tests: soft deletes, a server clock for `changed_at`, foreign
 * keys, and one account's rows per user id. Can be switched offline, or told to refuse rows.
 */
export class MemoryServer {
  readonly tables = new Map<RemoteTable, Map<string, RemoteRow>>();
  readonly photos = new Map<string, { bytes: ArrayBuffer; type: string }>();
  offline = false;
  /** Return a reason to refuse a row. */
  refuse: (table: RemoteTable, row: RemoteRow) => string | null = () => null;
  /** Runs before each upsert is stored, to change things mid-send. */
  beforeUpsert: (table: RemoteTable, rows: RemoteRow[]) => Promise<void> = async () => {};
  private clock = Date.parse('2026-12-18T10:00:00.000Z');

  table(name: RemoteTable): Map<string, RemoteRow> {
    let t = this.tables.get(name);
    if (!t) {
      t = new Map<string, RemoteRow>();
      this.tables.set(name, t);
    }
    return t;
  }

  /** Live (not deleted) rows of a table. */
  live(name: RemoteTable): RemoteRow[] {
    return [...this.table(name).values()].filter((r) => !r.deleted_at);
  }

  private tick() {
    this.clock += 1;
    return new Date(this.clock).toISOString().replace('Z', '+00:00');
  }

  private check() {
    if (this.offline) throw new RemoteError('offline', 'No connection.');
  }

  remoteFor(userId: string): SyncRemote {
    // eslint-disable-next-line @typescript-eslint/no-this-alias -- the remote's methods have their own `this`
    const server = this;
    const owns = (table: RemoteTable, row: RemoteRow | undefined): boolean => {
      if (!row) return false;
      if (table === 'people' || table === 'bills') return row.owner_id === userId;
      return owns('bills', server.table('bills').get(String(row.bill_id)));
    };
    return {
      userId,
      async upsert(table, rows) {
        server.check();
        await server.beforeUpsert(table, rows);
        for (const row of rows) {
          const reason = server.refuse(table, row);
          if (reason) throw new RemoteError('rejected', reason);
          for (const [column, parent] of PARENTS[table] ?? []) {
            if (!server.table(parent).has(String(row[column]))) {
              throw new RemoteError('rejected', `${table}.${column} not found`);
            }
          }
          const existing = server.table(table).get(keyOf(table, row));
          if (existing && !owns(table, existing)) throw new RemoteError('rejected', 'not yours');
        }
        for (const row of rows) {
          server.table(table).set(keyOf(table, row), { ...row, changed_at: server.tick() });
        }
      },
      async markDeleted(table, keys: RemoteKey[]) {
        await Promise.resolve();
        server.check();
        for (const key of keys) {
          const k = keyOf(table, key);
          const row = server.table(table).get(k);
          if (row && owns(table, row)) {
            server
              .table(table)
              .set(k, { ...row, deleted_at: server.tick(), changed_at: server.tick() });
          }
        }
      },
      async changedSince(table, since, limit) {
        await Promise.resolve();
        server.check();
        return [...server.table(table).values()]
          .filter((r) => owns(table, r))
          .filter((r) => since === null || Date.parse(String(r.changed_at)) > Date.parse(since))
          .sort((a, b) => Date.parse(String(a.changed_at)) - Date.parse(String(b.changed_at)))
          .slice(0, limit);
      },
      async putPhoto(path, bytes, type) {
        await Promise.resolve();
        server.check();
        if (!path.startsWith(`${userId}/`)) throw new RemoteError('rejected', 'not your folder');
        server.photos.set(path, { bytes: bytes.slice(0), type });
      },
      async getPhoto(path) {
        await Promise.resolve();
        server.check();
        if (!path.startsWith(`${userId}/`)) return null;
        return server.photos.get(path)?.bytes.slice(0) ?? null;
      },
      async removePhotos(paths) {
        await Promise.resolve();
        server.check();
        for (const path of paths) if (path.startsWith(`${userId}/`)) server.photos.delete(path);
      },
      async removeAllPhotos() {
        await Promise.resolve();
        server.check();
        for (const path of [...server.photos.keys()]) {
          if (path.startsWith(`${userId}/`)) server.photos.delete(path);
        }
        for (const [k, row] of server.table('photos')) {
          if (owns('photos', row)) server.table('photos').delete(k);
        }
      },
    };
  }
}
