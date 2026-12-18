import { useDeferredValue, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Clock, Search, SearchX, X } from 'lucide-react';
import { db } from '../../db/index.ts';
import { billTitle, listSettledBills, type BillSummary } from '../../db/bills.ts';
import { Screen } from '../../ui/Screen.tsx';
import { EmptyState } from '../../ui/EmptyState.tsx';
import { BillRow } from '../bills/BillRow.tsx';
import { DeletedBillToast } from '../bills/DeletedBillToast.tsx';

const MONTHS = new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric' });

/** Matches every word of the search against the bill's name, friends and date. */
function matches(summary: BillSummary, words: readonly string[]): boolean {
  const when = new Date(summary.bill.billedAt);
  const haystack = [
    billTitle(summary.bill),
    summary.bill.restaurant ?? '',
    ...summary.friendNames,
    MONTHS.format(when),
  ]
    .join(' ')
    .toLowerCase();
  return words.every((word) => haystack.includes(word));
}

/** Bills grouped by the month of the meal, newest first. */
function byMonth(bills: readonly BillSummary[]): [string, BillSummary[]][] {
  const groups = new Map<string, BillSummary[]>();
  for (const summary of bills) {
    const month = MONTHS.format(new Date(summary.bill.billedAt));
    groups.set(month, [...(groups.get(month) ?? []), summary]);
  }
  return [...groups];
}

export function HistoryScreen() {
  const bills = useLiveQuery(() => listSettledBills(db), []);
  const [query, setQuery] = useState('');
  const search = useDeferredValue(query);

  if (bills === undefined) return <Screen title="History">{null}</Screen>;

  if (bills.length === 0) {
    return (
      <Screen title="History">
        <EmptyState icon={Clock} title="Nothing settled yet">
          Bills move here once everyone has paid you back. Tick friends off on a bill’s pay cards as
          their money comes in.
        </EmptyState>
        <DeletedBillToast />
      </Screen>
    );
  }

  const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const found = words.length === 0 ? bills : bills.filter((s) => matches(s, words));

  return (
    <Screen title="History">
      <div role="search" className="relative mb-4">
        <Search
          aria-hidden
          size={18}
          className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-label-2"
        />
        <input
          type="search"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
          }}
          placeholder="Restaurant, friend or month"
          aria-label="Search past bills"
          enterKeyHint="search"
          autoCorrect="off"
          className="min-h-11 w-full rounded-xl bg-fill pr-11 pl-10 text-body placeholder:text-label-2 focus-visible:outline-2 focus-visible:outline-accent [&::-webkit-search-cancel-button]:hidden"
        />
        {query && (
          <button
            type="button"
            onClick={() => {
              setQuery('');
            }}
            aria-label="Clear search"
            className="absolute top-0 right-0 flex size-11 items-center justify-center text-label-2 active:opacity-60"
          >
            <X aria-hidden size={18} />
          </button>
        )}
      </div>

      {found.length === 0 ? (
        <EmptyState icon={SearchX} title={`No bills match “${search.trim()}”`}>
          Try a restaurant, a friend’s name or a month, such as December.
        </EmptyState>
      ) : (
        byMonth(found).map(([month, summaries]) => (
          <section key={month} className="mb-6" aria-label={month}>
            <h2 className="px-4 pb-1.5 text-footnote text-label-2 uppercase">{month}</h2>
            <ul className="divide-y divide-separator overflow-hidden rounded-card bg-surface">
              {summaries.map((summary) => (
                <li key={summary.bill.id}>
                  <BillRow summary={summary} />
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
      <DeletedBillToast />
    </Screen>
  );
}
