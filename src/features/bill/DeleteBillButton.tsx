import { useNavigate } from 'react-router';
import { Trash2 } from 'lucide-react';
import { db } from '../../db/index.ts';
import { deleteBill } from '../../db/bills.ts';
import { buttonClass } from '../../ui/button.ts';
import { keepDeletedBill } from '../bills/deletedBill.ts';

interface DeleteBillButtonProps {
  billId: string;
  /** The list to go back to, which offers Undo. */
  backTo: string;
  /** Runs first, to save the last edits so Undo brings them back too. */
  beforeDelete?: () => Promise<void>;
}

export function DeleteBillButton({ billId, backTo, beforeDelete }: DeleteBillButtonProps) {
  const navigate = useNavigate();
  async function remove() {
    await beforeDelete?.();
    const snapshot = await deleteBill(db, billId);
    if (snapshot) keepDeletedBill(snapshot);
    await navigate(backTo, { replace: true });
  }
  return (
    <button
      type="button"
      onClick={() => void remove()}
      className={buttonClass('secondary', 'mt-8 w-full text-danger')}
    >
      <Trash2 aria-hidden size={20} />
      Delete bill
    </button>
  );
}
