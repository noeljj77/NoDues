import { db } from '../../db/index.ts';
import { billTitle, restoreBill } from '../../db/bills.ts';
import { FloatingToast } from '../../ui/Toast.tsx';
import { clearDeletedBill, useDeletedBill } from './deletedBill.ts';

/** "Deleted … Undo", floating above the tab bar after a bill is deleted. */
export function DeletedBillToast() {
  const deleted = useDeletedBill();
  if (!deleted) return null;
  return (
    <FloatingToast
      message={`Deleted “${billTitle(deleted.bill)}”`}
      actionLabel="Undo"
      onAction={() => {
        clearDeletedBill();
        void restoreBill(db, deleted);
      }}
      onDismiss={clearDeletedBill}
    />
  );
}
