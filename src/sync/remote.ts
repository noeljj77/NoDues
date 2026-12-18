import type { RemoteKey, RemoteRow, RemoteTable } from './rows.ts';

/**
 * Why talking to the account failed:
 * - `offline`: no connection, or the server didn't answer. Try again later.
 * - `auth`: the sign-in has expired or was revoked. Sign in again.
 * - `rejected`: the server refused these rows. Retrying them as they are won't help.
 */
export type RemoteErrorKind = 'offline' | 'auth' | 'rejected';

export class RemoteError extends Error {
  constructor(
    readonly kind: RemoteErrorKind,
    message: string,
  ) {
    super(message);
    this.name = 'RemoteError';
  }
}

/** The account's storage, as sync needs it. Backed by Supabase in the app and by memory in tests. */
export interface SyncRemote {
  /** The signed-in account's id. */
  readonly userId: string;
  /** Inserts or replaces rows (by primary key), undeleting any that were deleted. */
  upsert(table: RemoteTable, rows: RemoteRow[]): Promise<void>;
  /** Marks rows deleted. Rows the server never had are ignored. */
  markDeleted(table: RemoteTable, keys: RemoteKey[]): Promise<void>;
  /**
   * Rows, deleted ones included, whose `changed_at` is after `since` (or all, for null),
   * oldest change first, at most `limit`.
   */
  changedSince(table: RemoteTable, since: string | null, limit: number): Promise<RemoteRow[]>;
  putPhoto(path: string, bytes: ArrayBuffer, type: string): Promise<void>;
  /** A stored photo's bytes, or null if there is none at `path`. */
  getPhoto(path: string): Promise<ArrayBuffer | null>;
  removePhotos(paths: string[]): Promise<void>;
  /** Removes every backed-up photo, and its row, from the account. */
  removeAllPhotos(): Promise<void>;
}
