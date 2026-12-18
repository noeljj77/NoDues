import type { ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { SearchX } from 'lucide-react';
import { db } from '../../db/index.ts';
import { loadBill, type LoadedBill } from '../../db/bills.ts';
import { Screen } from '../../ui/Screen.tsx';
import { EmptyState } from '../../ui/EmptyState.tsx';
import { buttonClass } from '../../ui/button.ts';

/** The bill named in the route, kept live: undefined while loading, null if it doesn't exist. */
function useRouteBill(): LoadedBill | null | undefined {
  const { billId = '' } = useParams();
  return useLiveQuery(async () => (await loadBill(db, billId)) ?? null, [billId]);
}

/** Renders `children` with the route's bill once it has loaded, or a friendly not-found screen. */
export function WithBill({ children }: { children: (bill: LoadedBill) => ReactNode }) {
  const loaded = useRouteBill();
  if (loaded === undefined) return null;
  if (loaded === null) {
    return (
      <Screen title="Bill not found" back={{ to: '/', label: 'Bills' }}>
        <EmptyState
          icon={SearchX}
          title="This bill isn’t on this phone"
          actions={
            <Link to="/" className={buttonClass('secondary')}>
              Go to Bills
            </Link>
          }
        >
          It may have been deleted.
        </EmptyState>
      </Screen>
    );
  }
  return children(loaded);
}
