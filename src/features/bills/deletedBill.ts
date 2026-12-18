import { useSyncExternalStore } from 'react';
import type { BillSnapshot } from '../../db/bills.ts';

/**
 * The bill deleted last, kept in memory for a few seconds so the list it returns to can offer
 * Undo. Never stored: closing the app forgets it.
 */
let deleted: BillSnapshot | null = null;
const listeners = new Set<() => void>();

function set(next: BillSnapshot | null) {
  deleted = next;
  for (const listener of listeners) listener();
}

export const keepDeletedBill = (snapshot: BillSnapshot) => {
  set(snapshot);
};
export const clearDeletedBill = () => {
  set(null);
};

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useDeletedBill(): BillSnapshot | null {
  return useSyncExternalStore(subscribe, () => deleted);
}
