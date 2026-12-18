import { Link } from 'react-router';
import { ChevronRight } from 'lucide-react';
import { billTitle, type BillSummary } from '../../db/bills.ts';
import { formatDayMonth } from '../../lib/dates.ts';
import { formatInr } from '../../lib/money.ts';

/** Drafts reopen where there's work left; shared and settled bills open on their pay cards. */
function billLink({ bill, totalPaise }: BillSummary): string {
  if (bill.status === 'draft') {
    if (totalPaise === 0) return `/bills/${bill.id}/lines`;
    return `/bills/${bill.id}/assign`;
  }
  return `/bills/${bill.id}`;
}

/** Who was there: "Asha, Ravi and Zoya", or how many when nobody was added. */
function whoWasThere({ friendNames, peopleCount }: BillSummary): string {
  if (friendNames.length === 0)
    return peopleCount === 1 ? 'Just you' : `${String(peopleCount)} people`;
  if (friendNames.length === 1) return `You and ${friendNames[0] ?? ''}`;
  return `${friendNames.slice(0, -1).join(', ')} and ${friendNames.at(-1) ?? ''}`;
}

export function BillRow({ summary }: { summary: BillSummary }) {
  const { bill, totalPaise } = summary;
  return (
    <Link
      to={billLink(summary)}
      className="flex min-h-16 items-center gap-3 py-2.5 pr-3 pl-4 active:bg-fill"
    >
      <span className="min-w-0 flex-1">
        <span className="block truncate text-body font-medium">{billTitle(bill)}</span>
        <span className="block truncate text-footnote text-label-2">
          {formatDayMonth(new Date(bill.billedAt))} · {whoWasThere(summary)}
          {bill.status === 'draft' && ' · Not finished'}
        </span>
      </span>
      <span className="money shrink-0 text-body">{formatInr(totalPaise)}</span>
      <ChevronRight aria-hidden size={18} className="shrink-0 text-label-3" />
    </Link>
  );
}
