import type { DBCore, DBCoreMutateRequest, DBCoreTable, Middleware } from 'dexie';

/**
 * The tables that sync to an account; settings and the outbox itself stay on the phone. In the
 * order rows are sent and fetched: people and bills before what hangs off them, so the
 * account's database never sees a line before its bill.
 */
export const SYNCED_TABLES = [
  'people',
  'bills',
  'billLines',
  'billPeople',
  'assignments',
  'photos',
] as const;
export type SyncedTable = (typeof SYNCED_TABLES)[number];

/** A row's primary key: an id, or [billId, personId] / [lineId, personId]. */
export type RowKey = string | readonly string[];

/**
 * One row changed on this phone and not yet sent. Only the key is kept: whatever the row holds
 * when it's sent is what goes, and a row that's gone by then is sent as deleted.
 */
export interface OutboxEntry {
  /** `table|key`, so repeated changes to one row make one entry. */
  id: string;
  table: SyncedTable;
  key: RowKey;
  /** Changes on every write, so sending only clears the entry if nothing changed meanwhile. */
  rev: string;
  /** Times sending this row was refused, and why, the last time. */
  failures?: number;
  error?: string;
}

export const outboxId = (table: SyncedTable, key: RowKey) => `${table}|${JSON.stringify(key)}`;

const isSynced = (name: string): name is SyncedTable =>
  (SYNCED_TABLES as readonly string[]).includes(name);

let revCounter = 0;
const nextRev = () => `${Date.now().toString(36)}.${(revCounter++).toString(36)}`;

/** A fresh outbox entry for one row. */
export const outboxEntry = (table: SyncedTable, key: RowKey): OutboxEntry => ({
  id: outboxId(table, key),
  table,
  key,
  rev: nextRev(),
});

type ChangeListener = () => void;
const listeners = new Set<ChangeListener>();

/** Called after any synced row changes on this phone. Returns an unsubscribe function. */
export function onLocalChange(listener: ChangeListener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The keys a successful write touched, leaving out any operation that failed. */
function succeeded(keys: readonly unknown[], failures: Record<number, Error>): RowKey[] {
  return keys.filter((k, i) => k !== undefined && !(i in failures)) as RowKey[];
}

/**
 * Records every write to a synced table in the outbox, in the same transaction, so a change
 * can't be saved without also being queued to send. Applies to the app's main connection;
 * rows arriving from the account are written through a connection without it.
 */
export const outboxMiddleware: Middleware<DBCore> = {
  stack: 'dbcore',
  name: 'outbox',
  create(down) {
    return {
      ...down,
      transaction(stores, mode, options) {
        const widen = mode === 'readwrite' && stores.some(isSynced) && !stores.includes('outbox');
        return down.transaction(widen ? [...stores, 'outbox'] : stores, mode, options);
      },
      table(name) {
        const table = down.table(name);
        if (!isSynced(name)) return table;
        const outbox = down.table('outbox');
        const recording: DBCoreTable = {
          ...table,
          async mutate(req: DBCoreMutateRequest) {
            let rangeKeys: unknown[] = [];
            if (req.type === 'deleteRange') {
              const found = await table.query({
                trans: req.trans,
                values: false,
                query: { index: table.schema.primaryKey, range: req.range },
              });
              rangeKeys = found.result;
            }
            const res = await table.mutate(req);
            const keys =
              req.type === 'delete'
                ? succeeded(req.keys, res.failures)
                : req.type === 'deleteRange'
                  ? (rangeKeys as RowKey[])
                  : succeeded(res.results ?? [], res.failures);
            if (keys.length > 0) {
              const values = keys.map((key) => outboxEntry(name, key));
              await outbox.mutate({ type: 'put', trans: req.trans, values });
              queueMicrotask(() => {
                listeners.forEach((l) => {
                  l();
                });
              });
            }
            return res;
          },
        };
        return recording;
      },
    };
  },
};
