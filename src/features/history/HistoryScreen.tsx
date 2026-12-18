import { useDeferredValue, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Clock, Search, SearchX, X } from 'lucide-react';
import { db } from '../../db/index.ts';
import { billTitle, listSettledBills, type BillSummary } from '../../db/bills.ts';
import { Screen } from '../../ui/Screen.tsx';
import { EmptyState } from '../../ui/EmptyState.tsx';
import { GroupedList } from '../../ui/GroupedList.tsx';
import { BillRow } from '../bills/BillRow.tsx';
import { DeletedBillToast } from '../bills/DeletedBillToast.tsx';

const MONTHS = new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric' });

interface Entry {
  summary: BillSummary;
  month: string;
  /** Everything the search looks in, lower-cased. */
  text: string;
}

function entryFor(summary: BillSummary): Entry {
  const month = MONTHS.format(new Date(summary.bill.billedAt));
  const text = [
    billTitle(summary.bill),
    summary.bill.restaurant ?? '',
    ...summary.friendNames,
    month,
  ]
    .join(' ')
    .toLowerCase();
  return { summary, month, text };
}

/** Bills grouped by the month of the meal, keeping their order. */
function byMonth(entries: readonly Entry[]): Map<string, BillSummary[]> {
  const groups = new Map<string, BillSummary[]>();
  for (const { month, summary } of entries) {
    const group = groups.get(month);
    if (group) group.push(summary);
    else groups.set(month, [summary]);
  }
  return groups;
}

export function HistoryScreen() {
  const bills = useLiveQuery(() => listSettledBills(db), []);
  const [query, setQuery] = useState('');
  const search = useDeferredValue(query);
  const entries = useMemo(() => bills?.map(entryFor) ?? [], [bills]);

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
  const found = entries.filter((e) => words.every((word) => e.text.includes(word)));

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
        [...byMonth(found)].map(([month, summaries]) => (
          <GroupedList key={month} header={month}>
            {summaries.map((summary) => (
              <li key={summary.bill.id}>
                <BillRow summary={summary} />
              </li>
            ))}
          </GroupedList>
        ))
      )}
      <DeletedBillToast />
    </Screen>
  );
}
