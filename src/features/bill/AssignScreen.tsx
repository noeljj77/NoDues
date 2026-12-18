import { useCallback, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { ArrowRight, Check, SlidersHorizontal, Users } from 'lucide-react';
import { db } from '../../db/index.ts';
import {
  adjustShares,
  setBillStatus,
  restoreLineAssignments,
  setLineAssignees,
  setShares,
  toSplitInput,
  type BillPerson,
  type LoadedBill,
} from '../../db/bills.ts';
import type { AssignmentRecord, BillLineRecord } from '../../db/schema.ts';
import { formatInr } from '../../lib/money.ts';
import { displayName } from '../../lib/names.ts';
import { largestRemainder } from '../../split/largestRemainder.ts';
import { unassignedItemIds } from '../../split/splitBill.ts';
import { Avatar } from '../../ui/Avatar.tsx';
import { Screen } from '../../ui/Screen.tsx';
import { Sheet } from '../../ui/Sheet.tsx';
import { Stepper } from '../../ui/Stepper.tsx';
import { Toast } from '../../ui/Toast.tsx';
import { buttonClass } from '../../ui/button.ts';
import { WithBill } from './useBill.tsx';

const EVERYONE = 'everyone';
const LONG_PRESS_MS = 450;
const MAX_SHARES = 99;

export function AssignScreen() {
  return <WithBill>{(loaded) => <Assign loaded={loaded} />}</WithBill>;
}

function sharesOf(loaded: LoadedBill, lineId: string): Map<string, number> {
  return new Map(
    loaded.assignments.filter((a) => a.lineId === lineId).map((a) => [a.personId, a.shares]),
  );
}

function Assign({ loaded }: { loaded: LoadedBill }) {
  const navigate = useNavigate();
  const billId = loaded.bill.id;
  const { people } = loaded;
  const [active, setActive] = useState<string>(people[0]?.id ?? EVERYONE);
  const [sheetLineId, setSheetLineId] = useState<string | null>(null);
  const [showError, setShowError] = useState(false);
  // What an item was shared as before a tap took someone off it, for Undo.
  const [undo, setUndo] = useState<{
    message: string;
    lineId: string;
    before: AssignmentRecord[];
  } | null>(null);
  const dismissUndo = useCallback(() => {
    setUndo(null);
  }, []);

  const items = loaded.lines.filter((l) => l.kind === 'item');
  const chargesPaise = loaded.lines
    .filter((l) => l.kind !== 'item')
    .reduce((sum, l) => sum + l.amountPaise, 0);
  const unassigned = new Set(unassignedItemIds(toSplitInput(loaded)));
  const activePerson = people.find((p) => p.id === active);
  const sheetLine = items.find((l) => l.id === sheetLineId);

  async function toggle(line: BillLineRecord) {
    setShowError(false);
    const shares = sharesOf(loaded, line.id);
    const before = loaded.assignments.filter((a) => a.lineId === line.id);
    const itemName = line.name.trim() || 'this item';
    if (active === EVERYONE) {
      const everyoneHasIt = people.every((p) => (shares.get(p.id) ?? 0) > 0);
      await setLineAssignees(db, billId, line.id, everyoneHasIt ? [] : people.map((p) => p.id));
      if (everyoneHasIt) setUndo({ message: `Cleared ${itemName}`, lineId: line.id, before });
    } else {
      const has = (shares.get(active) ?? 0) > 0;
      await setShares(db, billId, line.id, active, has ? 0 : 1);
      if (has) {
        const who = activePerson?.isSelf ? 'you' : (activePerson?.name ?? 'them');
        setUndo({ message: `Removed ${who} from ${itemName}`, lineId: line.id, before });
      }
    }
  }

  async function next() {
    if (unassigned.size > 0) {
      setShowError(true);
      document.getElementById(`item-${[...unassigned][0] ?? ''}`)?.scrollIntoView({
        block: 'center',
      });
      return;
    }
    // A settled bill opened from History to fix something stays settled.
    if (loaded.bill.status !== 'settled') await setBillStatus(db, billId, 'sent');
    await navigate(`/bills/${billId}`);
  }

  const hint =
    active === EVERYONE
      ? 'Tap items everyone shared'
      : `Tap what ${activePerson?.isSelf ? 'you' : (activePerson?.name ?? '')} had`;

  return (
    <Screen
      title="Who had what"
      back={{ to: `/bills/${billId}/people`, label: 'People' }}
      footer={
        <>
          {undo && (
            <Toast
              message={undo.message}
              actionLabel="Undo"
              onAction={() => {
                void restoreLineAssignments(db, billId, undo.lineId, undo.before);
                setUndo(null);
              }}
              onDismiss={dismissUndo}
            />
          )}
          <p className="mb-2 text-subhead font-medium" aria-live="polite">
            {hint}
          </p>
          <div
            role="radiogroup"
            aria-label="Assigning for"
            className="-mx-4 mb-3 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none]"
          >
            <PersonChip
              checked={active === EVERYONE}
              onSelect={() => {
                setActive(EVERYONE);
              }}
              label="Everyone"
              icon={
                <span
                  aria-hidden
                  className="grid h-6 w-6 place-items-center rounded-full bg-fill-strong"
                >
                  <Users size={14} strokeWidth={2.5} />
                </span>
              }
            />
            {people.map((person, index) => (
              <PersonChip
                key={person.id}
                checked={active === person.id}
                onSelect={() => {
                  setActive(person.id);
                }}
                label={displayName(person)}
                icon={
                  <Avatar
                    name={person.name || 'You'}
                    index={index}
                    isPayer={person.id === loaded.bill.payerPersonId}
                    size="sm"
                  />
                }
              />
            ))}
          </div>
          {showError && unassigned.size > 0 && (
            <p role="alert" className="mb-2 text-footnote text-danger">
              Give every item to someone first.
            </p>
          )}
          <button
            type="button"
            className={buttonClass('primary', 'w-full')}
            onClick={() => void next()}
          >
            {unassigned.size > 0
              ? `${String(unassigned.size)} ${unassigned.size === 1 ? 'item' : 'items'} left to assign`
              : 'See amounts'}
            {unassigned.size === 0 && <ArrowRight aria-hidden size={20} />}
          </button>
        </>
      }
    >
      <ul
        aria-label="Items"
        className="mt-2 divide-y divide-separator overflow-hidden rounded-card bg-surface"
      >
        {items.map((line) => (
          <ItemRow
            key={line.id}
            line={line}
            people={people}
            payerId={loaded.bill.payerPersonId}
            shares={sharesOf(loaded, line.id)}
            active={active}
            flagged={showError && unassigned.has(line.id)}
            onToggle={() => void toggle(line)}
            onAdjust={() => {
              setSheetLineId(line.id);
            }}
          />
        ))}
      </ul>
      {chargesPaise !== 0 && (
        <p className="px-4 pt-2 text-footnote text-label-2">
          Tax and charges of <span className="money">{formatInr(chargesPaise)}</span> are shared in
          proportion to what each person had.
        </p>
      )}
      <p className="px-4 pt-2 text-footnote text-label-2">
        Touch and hold an item, or use its shares button, to split it unevenly, like 2 naans to one
        person and 1 to another.
      </p>

      <Sheet
        open={sheetLine !== undefined}
        onClose={() => {
          setSheetLineId(null);
        }}
        title={sheetLine?.name ?? ''}
        subtitle={
          sheetLine && (
            <span className="money">
              {sheetLine.qty > 1 ? `${String(sheetLine.qty)} for ` : ''}
              {formatInr(sheetLine.amountPaise)}
            </span>
          )
        }
      >
        {sheetLine && (
          <SharesEditor
            line={sheetLine}
            people={people}
            payerId={loaded.bill.payerPersonId}
            shares={sharesOf(loaded, sheetLine.id)}
          />
        )}
      </Sheet>
    </Screen>
  );
}

interface PersonChipProps {
  checked: boolean;
  onSelect: () => void;
  label: string;
  icon: ReactNode;
}

function PersonChip({ checked, onSelect, label, icon }: PersonChipProps) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      onClick={onSelect}
      className={`inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full border-2 py-1 pr-4 pl-1.5 text-subhead font-semibold transition-[background-color,border-color] duration-150 active:opacity-70 ${
        checked ? 'border-accent bg-accent-tint' : 'border-transparent bg-fill'
      }`}
    >
      {icon}
      {label}
      {checked && <Check aria-hidden size={16} strokeWidth={3} className="-ml-0.5 text-accent" />}
    </button>
  );
}

interface ItemRowProps {
  line: BillLineRecord;
  people: BillPerson[];
  payerId: string;
  shares: Map<string, number>;
  active: string;
  flagged: boolean;
  onToggle: () => void;
  onAdjust: () => void;
}

function ItemRow({
  line,
  people,
  payerId,
  shares,
  active,
  flagged,
  onToggle,
  onAdjust,
}: ItemRowProps) {
  const timer = useRef<number | undefined>(undefined);
  const longPressed = useRef(false);

  const holders = people
    .map((p, index) => ({ person: p, index, shares: shares.get(p.id) ?? 0 }))
    .filter((h) => h.shares > 0);
  const uneven = new Set(holders.map((h) => h.shares)).size > 1;
  const pressed =
    active === EVERYONE ? holders.length === people.length : (shares.get(active) ?? 0) > 0;
  const who =
    holders.length === 0
      ? 'not assigned'
      : holders
          .map((h) => `${displayName(h.person)}${uneven ? ` ${String(h.shares)}` : ''}`)
          .join(', ');

  const cancel = () => {
    window.clearTimeout(timer.current);
  };
  const onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    longPressed.current = false;
    timer.current = window.setTimeout(() => {
      longPressed.current = true;
      if ('vibrate' in navigator) navigator.vibrate(10);
      onAdjust();
    }, LONG_PRESS_MS);
  };

  return (
    <li id={`item-${line.id}`} className={`flex items-stretch ${flagged ? 'bg-danger/10' : ''}`}>
      <button
        type="button"
        aria-pressed={pressed}
        aria-label={`${line.name}, ${formatInr(line.amountPaise)}, ${who}`}
        onPointerDown={onPointerDown}
        onPointerUp={cancel}
        onPointerLeave={cancel}
        onPointerCancel={cancel}
        onContextMenu={(e) => {
          e.preventDefault();
        }}
        onClick={() => {
          if (longPressed.current) {
            longPressed.current = false;
            return;
          }
          onToggle();
        }}
        className="flex min-h-16 min-w-0 flex-1 items-center gap-3 py-2.5 pl-4 text-left transition-colors select-none [-webkit-touch-callout:none] active:bg-fill"
      >
        <span
          aria-hidden
          className={`grid h-6 w-6 shrink-0 place-items-center rounded-full border-2 transition-colors ${
            pressed ? 'border-accent bg-accent text-on-accent' : 'border-label-3'
          }`}
        >
          {pressed && <Check size={14} strokeWidth={3.5} />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline justify-between gap-3">
            <span className="truncate text-body font-medium">
              {line.qty > 1 && <span className="money text-label-2">{line.qty}× </span>}
              {line.name}
            </span>
            <span className="money shrink-0 text-body">{formatInr(line.amountPaise)}</span>
          </span>
          <span aria-hidden className="mt-1 flex min-h-6 flex-wrap items-center gap-1">
            {holders.length === 0 ? (
              <span className={`text-footnote ${flagged ? 'text-danger' : 'text-warning'}`}>
                Not assigned
              </span>
            ) : (
              holders.map((h) => (
                <span key={h.person.id} className="inline-flex items-center gap-0.5">
                  <Avatar
                    name={h.person.name || 'You'}
                    index={h.index}
                    isPayer={h.person.id === payerId}
                    size="sm"
                  />
                  {uneven && (
                    <span className="money pr-1 text-footnote text-label-2">×{h.shares}</span>
                  )}
                </span>
              ))
            )}
          </span>
        </span>
      </button>
      <button
        type="button"
        aria-label={`Set shares for ${line.name}`}
        onClick={onAdjust}
        className="grid w-12 shrink-0 place-items-center text-label-2 transition-opacity active:opacity-50"
      >
        <SlidersHorizontal aria-hidden size={20} />
      </button>
    </li>
  );
}

interface SharesEditorProps {
  line: BillLineRecord;
  people: BillPerson[];
  payerId: string;
  shares: Map<string, number>;
}

function SharesEditor({ line, people, payerId, shares }: SharesEditorProps) {
  const counts = people.map((p) => shares.get(p.id) ?? 0);
  const total = counts.reduce((a, b) => a + b, 0);
  const parts = total > 0 ? largestRemainder(line.amountPaise, counts) : counts.map(() => 0);

  return (
    <>
      <ul className="divide-y divide-separator overflow-hidden rounded-card bg-surface">
        {people.map((person, i) => (
          <li key={person.id} className="flex min-h-14 items-center gap-3 py-1.5 pr-2 pl-4">
            <Avatar
              name={person.name || 'You'}
              index={i}
              isPayer={person.id === payerId}
              size="md"
            />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-body">{displayName(person)}</span>
              <span className="money block text-footnote text-label-2">
                {(counts[i] ?? 0) > 0 ? formatInr(parts[i] ?? 0) : 'None'}
              </span>
            </span>
            <Stepper
              value={counts[i] ?? 0}
              min={0}
              max={MAX_SHARES}
              label={`${displayName(person)}’s shares of ${line.name}`}
              onChange={(value) =>
                void adjustShares(
                  db,
                  line.billId,
                  line.id,
                  person.id,
                  value - (counts[i] ?? 0),
                  MAX_SHARES,
                )
              }
            />
          </li>
        ))}
      </ul>
      <p className="px-4 pt-2 text-footnote text-label-2">
        {line.qty > 1
          ? `Set how many of the ${String(line.qty)} each person had. `
          : 'Give someone 2 shares to have them pay twice as much. '}
        Total: <span className="money">{total}</span> {total === 1 ? 'share' : 'shares'}.
      </p>
      <button
        type="button"
        onClick={() =>
          void setLineAssignees(
            db,
            line.billId,
            line.id,
            people.map((p) => p.id),
          )
        }
        className={buttonClass('secondary', 'mt-4 w-full')}
      >
        <Users aria-hidden size={20} />
        Split equally with everyone
      </button>
    </>
  );
}
