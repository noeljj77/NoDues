import { NoDuesDB } from './schema.ts';

export * from './schema.ts';

/** The app's single database connection. */
export const db = new NoDuesDB();

/**
 * Asks the browser not to clear NoDues' data under storage pressure. Safari can
 * otherwise delete a site's IndexedDB after a week without visits; installed
 * Home Screen apps are exempt, so this mostly matters before installing.
 */
export async function requestPersistentStorage(): Promise<boolean> {
  if (!('storage' in navigator) || typeof navigator.storage.persist !== 'function') return false;
  if (await navigator.storage.persisted()) return true;
  return navigator.storage.persist();
}

/**
 * A second connection to the same database that doesn't queue changes to send. Sync writes
 * rows arriving from the account through it, so they aren't sent straight back.
 */
export const syncDb = new NoDuesDB('nodues', { recordChanges: false });
