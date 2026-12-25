import { useEffect } from 'react';
import { Link } from 'react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { Camera, Keyboard, Receipt } from 'lucide-react';
import { db } from '../../db/index.ts';
import { listOpenBills, purgeEmptyDrafts, settleFinishedBills } from '../../db/bills.ts';
import { BillRow } from './BillRow.tsx';
import { BackupReminder } from './BackupReminder.tsx';
import { DeletedBillToast } from './DeletedBillToast.tsx';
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

export function BillsScreen() {
  const bills = useLiveQuery(() => listOpenBills(db), []);
  const isNew = useLiveQuery(async () => (await db.bills.count()) === 0, []);
  useEffect(() => {
    void purgeEmptyDrafts(db);
    void settleFinishedBills(db);
  }, []);

  if (bills === undefined || isNew === undefined) return <Screen title="Bills">{null}</Screen>;

  if (bills.length === 0) {
    return (
      <Screen title="Bills">
        <EmptyState
          icon={Receipt}
          title="No bills yet"
          actions={
            <>
              <NewBillButtons />
              {isNew && (
                <Link to="/settings/backup" className={buttonClass('plain')}>
                  Restore from a backup
                </Link>
              )}
            </>
          }
        >
          Photograph a restaurant bill or type it in. NoDues works out everyone’s exact share, tax
          included.
        </EmptyState>
        <BackupReminder />
        <DeletedBillToast />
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
          {bills.map((summary) => (
            <li key={summary.bill.id}>
              <BillRow summary={summary} />
            </li>
          ))}
        </ul>
      </section>
      <BackupReminder />
      <DeletedBillToast />
    </Screen>
  );
}
