import { db } from '../../db/index.ts';
import { billTitle, restoreBill } from '../../db/bills.ts';
import { Toast } from '../../ui/Toast.tsx';
import { clearDeletedBill, useDeletedBill } from './deletedBill.ts';

/** "Deleted … Undo", floating above the tab bar after a bill is deleted. */
export function DeletedBillToast() {
  const deleted = useDeletedBill();
  if (!deleted) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(env(safe-area-inset-bottom)+3.75rem)] z-40">
      <div className="px-safe pointer-events-auto mx-auto max-w-xl">
        <Toast
          message={`Deleted “${billTitle(deleted.bill)}”`}
          actionLabel="Undo"
          onAction={() => {
            clearDeletedBill();
            void restoreBill(db, deleted);
          }}
          onDismiss={clearDeletedBill}
        />
      </div>
    </div>
  );
}
