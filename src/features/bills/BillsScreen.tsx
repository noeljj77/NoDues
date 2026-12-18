import { useEffect } from 'react';
import { Link } from 'react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { Camera, ChevronRight, Keyboard, Receipt } from 'lucide-react';
import { db } from '../../db/index.ts';
import { billTitle, listOpenBills, purgeEmptyDrafts, type BillSummary } from '../../db/bills.ts';
import { formatDayMonth } from '../../lib/dates.ts';
import { formatInr } from '../../lib/money.ts';
import { Screen } from '../../ui/Screen.tsx';
import { EmptyState } from '../../ui/EmptyState.tsx';
import { buttonClass } from '../../ui/button.ts';

function NewBillButtons() {
  return (
    <>
      <Link to="/new/scan" className={buttonClass('primary')}>
        <Camera aria-hidden size={20} />
        Scan a bill
      </Link>
      <Link to="/new/manual" className={buttonClass('secondary')}>
        <Keyboard aria-hidden size={20} />
        Type a bill
      </Link>
    </>
  );
}

/** Drafts reopen where there's work left; shared bills open on their pay cards. */
function billLink({ bill, totalPaise }: BillSummary): string {
  if (bill.status === 'draft') {
    if (totalPaise === 0) return `/bills/${bill.id}/${bill.photoId ? 'scan' : 'lines'}`;
    return `/bills/${bill.id}/assign`;
  }
  return `/bills/${bill.id}`;
}

export function BillsScreen() {
  const bills = useLiveQuery(() => listOpenBills(db), []);
  useEffect(() => {
    void purgeEmptyDrafts(db);
  }, []);

  if (bills === undefined) return <Screen title="Bills">{null}</Screen>;

  if (bills.length === 0) {
    return (
      <Screen title="Bills">
        <EmptyState icon={Receipt} title="No bills yet" actions={<NewBillButtons />}>
          Photograph a restaurant bill or type it in. NoDues works out everyone’s exact share, tax
          included.
        </EmptyState>
      </Screen>
    );
  }

  return (
    <Screen title="Bills">
      <div className="mt-2 grid grid-cols-2 gap-2">
        <NewBillButtons />
      </div>
      <section className="mt-6" aria-labelledby="open-bills">
        <h2 id="open-bills" className="px-4 pb-1.5 text-footnote text-label-2 uppercase">
          Waiting to be paid
        </h2>
        <ul className="divide-y divide-separator overflow-hidden rounded-card bg-surface">
          {bills.map((summary) => {
            const { bill, totalPaise, peopleCount } = summary;
            const draft = bill.status === 'draft';
            return (
              <li key={bill.id}>
                <Link
                  to={billLink(summary)}
                  className="flex min-h-16 items-center gap-3 py-2.5 pr-3 pl-4 active:bg-fill"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-body font-medium">{billTitle(bill)}</span>
                    <span className="block text-footnote text-label-2">
                      {formatDayMonth(new Date(bill.billedAt))} ·{' '}
                      {peopleCount === 1 ? '1 person' : `${String(peopleCount)} people`}
                      {draft && ' · Not finished'}
                    </span>
                  </span>
                  <span className="money shrink-0 text-body">{formatInr(totalPaise)}</span>
                  <ChevronRight aria-hidden size={18} className="shrink-0 text-label-3" />
                </Link>
              </li>
            );
          })}
        </ul>
      </section>
    </Screen>
  );
}
