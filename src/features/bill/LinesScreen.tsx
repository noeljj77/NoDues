import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { ArrowRight, Plus, X } from 'lucide-react';
import { db } from '../../db/index.ts';
import { saveBillDetails, saveLines, type LoadedBill } from '../../db/bills.ts';
import { formatInr } from '../../lib/money.ts';
import { Screen } from '../../ui/Screen.tsx';
import { Stepper } from '../../ui/Stepper.tsx';
import { buttonClass } from '../../ui/button.ts';
import { WithBill } from './useBill.tsx';
import {
  blankCharge,
  blankItem,
  chargeLabels,
  checkLines,
  fromBillLines,
  lineAmount,
  lineProblems,
  MAX_QTY,
  toDraftLines,
  type ChargeKind,
  type EditorLine,
} from './lineEditor.ts';

const chargeKinds: readonly ChargeKind[] = ['tax', 'service', 'discount', 'roundoff', 'other'];

/** yyyy-mm-dd in the phone's time zone, for a date input. */
function toDateInput(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${String(d.getFullYear())}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** The picked day, keeping the original time of day. */
function fromDateInput(value: string, originalIso: string): string {
  const [y, m, d] = value.split('-').map(Number);
  const original = new Date(originalIso);
  if (!y || !m || !d) return originalIso;
  return new Date(y, m - 1, d, original.getHours(), original.getMinutes()).toISOString();
}

interface EditorState {
  lines: EditorLine[];
  restaurant: string;
  date: string;
}

async function persist(billId: string, billedAt: string, state: EditorState): Promise<void> {
  await saveBillDetails(db, billId, {
    restaurant: state.restaurant,
    billedAt: fromDateInput(state.date, billedAt),
  });
  // Half-typed prices aren't saved; the last valid lines stay until they're fixed.
  if (checkLines(state.lines).ok) await saveLines(db, billId, toDraftLines(state.lines));
}

export function LinesScreen() {
  return <WithBill>{(loaded) => <LinesEditor key={loaded.bill.id} loaded={loaded} />}</WithBill>;
}

function LinesEditor({ loaded }: { loaded: LoadedBill }) {
  const navigate = useNavigate();
  const { id: billId, billedAt } = loaded.bill;

  const [state, setState] = useState<EditorState>(() => {
    const rows = fromBillLines(loaded.lines);
    return {
      lines: rows.some((r) => r.kind === 'item') ? rows : [blankItem(), ...rows],
      restaurant: loaded.bill.restaurant ?? '',
      date: toDateInput(billedAt),
    };
  });
  const [showErrors, setShowErrors] = useState(false);
  const [focusId, setFocusId] = useState<string | null>(null);
  const check = checkLines(state.lines);

  // Save a moment after typing stops, and straight away when leaving the screen.
  const pending = useRef<EditorState | null>(null);
  useEffect(() => {
    if (!pending.current) return;
    const timer = setTimeout(() => {
      const next = pending.current;
      pending.current = null;
      if (next) void persist(billId, billedAt, next);
    }, 400);
    return () => {
      clearTimeout(timer);
    };
  }, [state, billId, billedAt]);
  useEffect(
    () => () => {
      if (pending.current) void persist(billId, billedAt, pending.current);
    },
    [billId, billedAt],
  );

  function change(update: (s: EditorState) => EditorState) {
    setState((s) => {
      const next = update(s);
      pending.current = next;
      return next;
    });
  }

  const updateLine = (id: string, patch: Partial<EditorLine>) => {
    change((s) => ({ ...s, lines: s.lines.map((l) => (l.id === id ? { ...l, ...patch } : l)) }));
  };
  const removeLine = (id: string) => {
    change((s) => ({ ...s, lines: s.lines.filter((l) => l.id !== id) }));
  };
  const addLine = (line: EditorLine) => {
    change((s) => ({ ...s, lines: [...s.lines, line] }));
    setFocusId(line.id);
  };

  async function next() {
    if (!check.ok) {
      setShowErrors(true);
      return;
    }
    pending.current = null;
    await persist(billId, billedAt, state);
    await navigate(`/bills/${billId}/people`);
  }

  const items = state.lines.filter((l) => l.kind === 'item');
  const charges = state.lines.filter((l) => l.kind !== 'item');
  const focusRef = (id: string) => (el: HTMLInputElement | null) => {
    if (el && focusId === id) {
      el.focus();
      setFocusId(null);
    }
  };

  return (
    <Screen
      title="Items"
      back={{ to: '/', label: 'Bills' }}
      footer={
        <>
          <div className="mb-2 flex items-baseline justify-between gap-4">
            <span className="text-subhead text-label-2">
              {check.itemCount === 1 ? '1 item' : `${String(check.itemCount)} items`}
              {charges.length > 0 && ', with charges'}
            </span>
            <span className="money text-title-3 font-semibold" aria-label="Bill total">
              {formatInr(check.totalPaise)}
            </span>
          </div>
          {showErrors && check.message && (
            <p role="alert" className="mb-2 text-footnote text-danger">
              {check.message}
            </p>
          )}
          <button
            type="button"
            className={buttonClass('primary', 'w-full')}
            onClick={() => void next()}
          >
            Add people
            <ArrowRight aria-hidden size={20} />
          </button>
        </>
      }
    >
      <section className="mt-2">
        <ul className="divide-y divide-separator overflow-hidden rounded-card bg-surface">
          <li className="flex min-h-11 items-center gap-3 px-4">
            <label htmlFor="restaurant" className="w-24 shrink-0 text-body">
              Restaurant
            </label>
            <input
              id="restaurant"
              value={state.restaurant}
              onChange={(e) => {
                const restaurant = e.target.value;
                change((s) => ({ ...s, restaurant }));
              }}
              placeholder="Optional"
              autoCapitalize="words"
              autoComplete="off"
              enterKeyHint="next"
              className="min-h-11 min-w-0 flex-1 bg-transparent text-right text-body placeholder:text-label-3 focus-visible:outline-none"
            />
          </li>
          <li className="flex min-h-11 items-center gap-3 px-4">
            <label htmlFor="billed-on" className="w-24 shrink-0 text-body">
              Date
            </label>
            <input
              id="billed-on"
              type="date"
              value={state.date}
              required
              onChange={(e) => {
                const date = e.target.value;
                if (date) change((s) => ({ ...s, date }));
              }}
              className="min-h-11 min-w-0 flex-1 bg-transparent text-right text-body text-accent"
            />
          </li>
        </ul>
      </section>

      <section className="mt-6" aria-labelledby="items-heading">
        <h2 id="items-heading" className="px-4 pb-1.5 text-footnote text-label-2 uppercase">
          Items
        </h2>
        <ul className="divide-y divide-separator overflow-hidden rounded-card bg-surface">
          {items.map((line, index) => (
            <ItemRow
              key={line.id}
              line={line}
              number={index + 1}
              showErrors={showErrors}
              nameRef={focusRef(line.id)}
              onChange={(patch) => {
                updateLine(line.id, patch);
              }}
              onRemove={
                items.length > 1
                  ? () => {
                      removeLine(line.id);
                    }
                  : undefined
              }
            />
          ))}
          <li>
            <button
              type="button"
              onClick={() => {
                addLine(blankItem());
              }}
              className="flex min-h-11 w-full items-center gap-2 px-4 text-body text-accent active:bg-fill"
            >
              <Plus aria-hidden size={20} />
              Add item
            </button>
          </li>
        </ul>
        <p className="px-4 pt-1.5 text-footnote text-label-2">
          Type the price of one, then set how many. Prices are in rupees.
        </p>
      </section>

      <section className="mt-6" aria-labelledby="charges-heading">
        <h2 id="charges-heading" className="px-4 pb-1.5 text-footnote text-label-2 uppercase">
          Tax and charges
        </h2>
        {charges.length > 0 && (
          <ul className="mb-3 divide-y divide-separator overflow-hidden rounded-card bg-surface">
            {charges.map((line) => (
              <ChargeRow
                key={line.id}
                line={line}
                showErrors={showErrors}
                priceRef={focusRef(line.id)}
                onChange={(patch) => {
                  updateLine(line.id, patch);
                }}
                onRemove={() => {
                  removeLine(line.id);
                }}
              />
            ))}
          </ul>
        )}
        <div className="flex flex-wrap gap-2">
          {chargeKinds.map((kind) => (
            <button
              key={kind}
              type="button"
              onClick={() => {
                addLine(blankCharge(kind));
              }}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-surface px-4 text-subhead font-medium text-accent transition-opacity active:opacity-60"
            >
              <Plus aria-hidden size={16} strokeWidth={2.5} />
              <span>
                <span className="sr-only">Add </span>
                {chargeLabels[kind]}
              </span>
            </button>
          ))}
        </div>
        <p className="px-4 pt-2 text-footnote text-label-2">
          Add CGST and SGST as two tax lines, as printed. Tax and charges are shared in proportion
          to what each person had.
        </p>
      </section>
    </Screen>
  );
}

const inputClass =
  'min-h-11 min-w-0 bg-transparent text-body placeholder:text-label-3 focus-visible:outline-none aria-invalid:text-danger';

interface ItemRowProps {
  line: EditorLine;
  number: number;
  showErrors: boolean;
  nameRef: (el: HTMLInputElement | null) => void;
  onChange: (patch: Partial<EditorLine>) => void;
  onRemove?: () => void;
}

function ItemRow({ line, number, showErrors, nameRef, onChange, onRemove }: ItemRowProps) {
  const problems = lineProblems(line);
  const label = line.name.trim() || `item ${String(number)}`;
  const priceTyped = line.price.trim() !== '';
  const badPrice = problems.includes('price') && (showErrors || priceTyped);
  const amount = lineAmount(line);

  return (
    <li className="py-1 pl-4">
      <div className="flex items-center gap-1">
        <input
          ref={nameRef}
          value={line.name}
          onChange={(e) => {
            onChange({ name: e.target.value });
          }}
          aria-label={`Name of item ${String(number)}`}
          aria-invalid={showErrors && problems.includes('name')}
          placeholder={showErrors && problems.includes('name') ? 'Name needed' : 'Item name'}
          autoCapitalize="words"
          autoComplete="off"
          enterKeyHint="next"
          className={`${inputClass} flex-1 font-medium placeholder:aria-invalid:text-danger`}
        />
        {onRemove && (
          <button
            type="button"
            onClick={onRemove}
            aria-label={`Remove ${label}`}
            className="grid h-11 w-11 shrink-0 place-items-center text-label-3 transition-opacity active:opacity-50"
          >
            <X aria-hidden size={18} />
          </button>
        )}
      </div>
      <div className="flex items-center gap-3 pr-4 pb-1">
        <Stepper
          value={line.qty}
          min={1}
          max={MAX_QTY}
          label={`${label} quantity`}
          onChange={(qty) => {
            onChange({ qty });
          }}
        />
        <label className="flex min-w-0 flex-1 items-center justify-end gap-1 text-label-2">
          <span aria-hidden>{line.qty > 1 ? '× ₹' : '₹'}</span>
          <input
            value={line.price}
            onChange={(e) => {
              onChange({ price: e.target.value });
            }}
            aria-label={`Price of one ${label}, in rupees`}
            aria-invalid={badPrice}
            inputMode="decimal"
            placeholder="0.00"
            autoComplete="off"
            enterKeyHint="done"
            className={`${inputClass} money w-24 text-right text-label`}
          />
        </label>
      </div>
      {line.qty > 1 && amount !== null && (
        <p className="money pr-4 pb-2 text-right text-subhead text-label-2">
          {String(line.qty)} for {formatInr(amount)}
        </p>
      )}
    </li>
  );
}

interface ChargeRowProps {
  line: EditorLine;
  showErrors: boolean;
  priceRef: (el: HTMLInputElement | null) => void;
  onChange: (patch: Partial<EditorLine>) => void;
  onRemove: () => void;
}

function ChargeRow({ line, showErrors, priceRef, onChange, onRemove }: ChargeRowProps) {
  const problems = lineProblems(line);
  const badPrice = problems.includes('price') && (showErrors || line.price.trim() !== '');
  const label = line.name.trim() || chargeLabels[line.kind as ChargeKind];

  return (
    <li className="flex items-center gap-2 pl-4">
      <input
        value={line.name}
        onChange={(e) => {
          onChange({ name: e.target.value });
        }}
        aria-label={`${chargeLabels[line.kind as ChargeKind]} name`}
        aria-invalid={showErrors && problems.includes('name')}
        placeholder={chargeLabels[line.kind as ChargeKind]}
        autoComplete="off"
        className={`${inputClass} flex-1`}
      />
      {line.kind === 'roundoff' ? (
        <button
          type="button"
          onClick={() => {
            onChange({ negative: !line.negative });
          }}
          aria-label={
            line.negative ? 'Round-off subtracts. Make it add' : 'Round-off adds. Make it subtract'
          }
          className="grid h-11 w-9 shrink-0 place-items-center rounded-lg text-title-3 font-semibold text-accent active:bg-fill"
        >
          {line.negative ? '−' : '+'}
        </button>
      ) : (
        line.negative && (
          <span aria-hidden className="text-body text-label-2">
            −
          </span>
        )
      )}
      <label className="flex items-center gap-1 text-label-2">
        <span aria-hidden>₹</span>
        <input
          ref={priceRef}
          value={line.price}
          onChange={(e) => {
            onChange({ price: e.target.value });
          }}
          aria-label={`${label} amount, in rupees${line.kind === 'discount' ? ', taken off the bill' : ''}`}
          aria-invalid={badPrice}
          inputMode="decimal"
          placeholder="0.00"
          autoComplete="off"
          className={`${inputClass} money w-24 text-right`}
        />
      </label>
      <button
        type="button"
        onClick={onRemove}
        aria-label={`Remove ${label}`}
        className="grid h-11 w-11 shrink-0 place-items-center text-label-3 transition-opacity active:opacity-50"
      >
        <X aria-hidden size={18} />
      </button>
    </li>
  );
}
