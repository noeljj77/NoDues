import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  ArrowRight,
  CircleCheck,
  Ellipsis,
  Merge,
  Plus,
  Split,
  Trash2,
  TriangleAlert,
} from 'lucide-react';
import { db } from '../../db/index.ts';
import {
  editTables,
  restoreLineAssignments,
  saveBillDetails,
  saveLines,
  saveUnfinished,
  type LoadedBill,
} from '../../db/bills.ts';
import type { AssignmentRecord } from '../../db/schema.ts';
import { formatInr, paiseToDecimal, parseRupees } from '../../lib/money.ts';
import { usePhotoUrl } from '../../lib/usePhotoUrl.ts';
import { checkTotal } from '../../parser/total.ts';
import { Screen } from '../../ui/Screen.tsx';
import { Sheet } from '../../ui/Sheet.tsx';
import { Stepper } from '../../ui/Stepper.tsx';
import { Toast } from '../../ui/Toast.tsx';
import { buttonClass } from '../../ui/button.ts';
import type { PhotoBox } from '../capture/BillPhoto.tsx';
import { DeleteBillButton } from './DeleteBillButton.tsx';
import { CurrencyNotice } from './CurrencyNotice.tsx';
import { PhotoStrip } from './PhotoStrip.tsx';
import { PhotoViewer } from './PhotoViewer.tsx';
import { WithBill } from './useBill.tsx';
import {
  blankCharge,
  blankItem,
  chargeLabels,
  checkLines,
  fromBillLines,
  joinWithNext,
  linesToSave,
  lineAmount,
  lineProblems,
  markChecked,
  MAX_QTY,
  needsCheck,
  nextInGroup,
  sameEaters,
  scanNote,
  splitLine,
  withUnfinished,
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
  /** The grand total printed on the bill, as typed, in rupees. Empty if not known. */
  printedTotal: string;
}

/** The printed total as paise: null when left empty, undefined while what's typed isn't valid. */
function printedTotalOf(state: EditorState): number | null | undefined {
  if (state.printedTotal.trim() === '') return null;
  return parseRupees(state.printedTotal) ?? undefined;
}

async function persist(billId: string, billedAt: string, state: EditorState): Promise<void> {
  // One transaction, so the screen's live query wakes once per save.
  await db.transaction('rw', [...editTables(db), db.settings], async () => {
    // Deleted while this was waiting to save, here or on another phone.
    if (!(await db.bills.get(billId))) return;
    await saveBillDetails(db, billId, {
      restaurant: state.restaurant,
      billedAt: fromDateInput(state.date, billedAt),
      printedTotalPaise: printedTotalOf(state),
    });
    const stored = await db.billLines.where('billId').equals(billId).toArray();
    const { lines, unfinished } = linesToSave(state.lines, stored);
    await saveLines(db, billId, lines);
    await saveUnfinished(db, billId, unfinished);
  });
}

export function LinesScreen() {
  return <WithBill>{(loaded) => <LinesEditor key={loaded.bill.id} loaded={loaded} />}</WithBill>;
}

/** The last change to the list of lines, kept for a few seconds so it can be undone. */
interface LineUndo {
  message: string;
  /** Puts the lines back into the list as it is now. */
  putBack: (lines: EditorLine[]) => EditorLine[];
  /** Who had them. */
  assignments: AssignmentRecord[];
}

function LinesEditor({ loaded }: { loaded: LoadedBill }) {
  const navigate = useNavigate();
  const { id: billId, billedAt, photoId } = loaded.bill;
  const scanned = photoId !== null;

  const [state, setState] = useState<EditorState>(() => {
    const rows = withUnfinished(fromBillLines(loaded.lines), loaded.unfinished ?? []);
    const total = loaded.bill.printedTotalPaise;
    return {
      lines: rows.some((r) => r.kind === 'item') ? rows : [blankItem(), ...rows],
      restaurant: loaded.bill.restaurant ?? '',
      date: toDateInput(billedAt),
      printedTotal: total === null ? '' : paiseToDecimal(total),
    };
  });
  // Why each scanned line was marked, from what was read, before any edits.
  const [{ notes, foundOnScan }] = useState(() => ({
    notes: new Map(
      loaded.lines.flatMap((l) => {
        const note = scanNote(l);
        return note ? [[l.id, note] as const] : [];
      }),
    ),
    foundOnScan: loaded.lines.filter((l) => l.source === 'ocr').length,
  }));

  const [showErrors, setShowErrors] = useState(false);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [optionsFor, setOptionsFor] = useState<string | null>(null);
  const [undo, setUndo] = useState<LineUndo | null>(null);
  const [viewing, setViewing] = useState(false);
  const check = checkLines(state.lines);

  const photo = useLiveQuery(() => (photoId ? db.photos.get(photoId) : undefined), [photoId]);
  const photoSrc = usePhotoUrl(photo);
  const ocr = photo?.ocr ?? null;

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

  const changeLines = (update: (lines: EditorLine[]) => EditorLine[]) => {
    change((s) => ({ ...s, lines: update(s.lines) }));
  };
  // Changing a scanned line counts as checking it.
  const updateLine = (id: string, patch: Partial<EditorLine>) => {
    changeLines((lines) => lines.map((l) => (l.id === id ? markChecked({ ...l, ...patch }) : l)));
  };
  const addLine = (line: EditorLine) => {
    changeLines((lines) => [...lines, line]);
    setFocusId(line.id);
  };
  const deleteLine = (id: string) => {
    const index = state.lines.findIndex((l) => l.id === id);
    const line = state.lines[index];
    if (!line) return;
    changeLines((lines) => lines.filter((l) => l.id !== id));
    const name = line.name.trim();
    setUndo({
      message: `Deleted ${name ? `“${name}”` : 'the line'}`,
      putBack: (lines) => [...lines.slice(0, index), line, ...lines.slice(index)],
      assignments: loaded.assignments.filter((a) => a.lineId === id),
    });
    if (selected === id) setSelected(null);
  };
  const joinLine = (line: EditorLine) => {
    const following = nextInGroup(state.lines, line.id);
    const at = state.lines.findIndex((l) => l.id === line.id);
    if (!following) return;
    // One friend's dish must not quietly become another's.
    const same = sameEaters(loaded.assignments, line.id, following.id);
    const joined = joinWithNext(state.lines, line.id, same);
    const joinedId = joined[at]?.id;
    changeLines(() => joined);
    setUndo({
      message: same ? 'Joined the two lines' : 'Joined. Now choose who had it',
      putBack: (lines) => lines.flatMap((l) => (l.id === joinedId ? [line, following] : [l])),
      assignments: loaded.assignments.filter(
        (a) => a.lineId === line.id || a.lineId === following.id,
      ),
    });
  };
  async function undoLast() {
    if (!undo) return;
    setUndo(null);
    const next = { ...state, lines: undo.putBack(state.lines) };
    setState(next);
    // The lines must be saved again before the people who had them can be put back.
    pending.current = null;
    await persist(billId, billedAt, next);
    for (const lineId of new Set(undo.assignments.map((a) => a.lineId))) {
      const theirs = undo.assignments.filter((a) => a.lineId === lineId);
      await restoreLineAssignments(db, billId, lineId, theirs);
    }
  }
  const dismissToast = useCallback(() => {
    setUndo(null);
  }, []);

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
  const toCheck = state.lines.filter(needsCheck).length;
  const focusRef = (id: string) => (el: HTMLInputElement | null) => {
    if (el && focusId === id) {
      el.focus();
      setFocusId(null);
    }
  };
  const boxes: PhotoBox[] = state.lines.flatMap((l) =>
    l.origin?.bbox ? [{ id: l.id, bbox: l.origin.bbox, doubtful: needsCheck(l) }] : [],
  );
  const optionsLine = state.lines.find((l) => l.id === optionsFor);

  const rowProps = (line: EditorLine) => ({
    line,
    showErrors,
    note: needsCheck(line) ? (notes.get(line.id) ?? 'Check this line against the photo.') : null,
    selected: selected === line.id,
    onSelect: () => {
      setSelected(line.id);
    },
    onChange: (patch: Partial<EditorLine>) => {
      updateLine(line.id, patch);
    },
    onChecked: () => {
      updateLine(line.id, {});
    },
    onOptions: () => {
      setOptionsFor(line.id);
    },
  });

  return (
    <Screen
      title={scanned ? 'Check the bill' : 'Items'}
      back={{ to: '/', label: 'Bills' }}
      footer={
        <>
          {undo && (
            <Toast
              message={undo.message}
              actionLabel="Undo"
              onAction={() => void undoLast()}
              onDismiss={dismissToast}
            />
          )}
          <TotalSummary state={state} itemCount={check.itemCount} totalPaise={check.totalPaise} />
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
      {scanned && photoSrc && ocr && (
        <>
          <PhotoStrip
            src={photoSrc}
            frame={ocr}
            boxes={boxes}
            selected={selected}
            onOpen={() => {
              setViewing(true);
            }}
          />
          {viewing && (
            <PhotoViewer
              open
              onClose={() => {
                setViewing(false);
              }}
              src={photoSrc}
              frame={ocr}
              boxes={boxes}
              selected={selected}
            />
          )}
        </>
      )}
      {scanned && (
        <ScanSummary
          found={foundOnScan}
          toCheck={toCheck}
          backupReader={loaded.bill.ocrEngine === 'tesseract'}
        />
      )}
      <CurrencyNotice photoId={photoId} />

      <section className="mt-2">
        <ul className="divide-y divide-separator overflow-hidden rounded-card bg-surface">
          <li className="flex min-h-11 items-center gap-3 px-4">
            <label htmlFor="restaurant" className="w-28 shrink-0 text-body">
              Restaurant
            </label>
            <input
              id="restaurant"
              value={state.restaurant}
              maxLength={200}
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
            <label htmlFor="billed-on" className="w-28 shrink-0 text-body">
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
          <li className="flex min-h-11 items-center gap-3 px-4">
            <label htmlFor="printed-total" className="w-28 shrink-0 text-body">
              Printed total
            </label>
            <span aria-hidden className="ml-auto text-label-2">
              ₹
            </span>
            <input
              id="printed-total"
              value={state.printedTotal}
              onChange={(e) => {
                const printedTotal = e.target.value;
                change((s) => ({ ...s, printedTotal }));
              }}
              aria-invalid={printedTotalOf(state) === undefined}
              aria-describedby="printed-total-help"
              inputMode="decimal"
              placeholder="Optional"
              autoComplete="off"
              className="money min-h-11 w-28 min-w-0 bg-transparent text-right text-body placeholder:text-label-3 focus-visible:outline-none aria-invalid:text-danger"
            />
          </li>
        </ul>
        <p id="printed-total-help" className="px-4 pt-1.5 text-footnote text-label-2">
          The grand total at the bottom of the bill, to check the lines against.
        </p>
      </section>

      <section className="mt-6" aria-labelledby="items-heading">
        <h2 id="items-heading" className="px-4 pb-1.5 text-footnote text-label-2 uppercase">
          Items
        </h2>
        <ul className="divide-y divide-separator overflow-hidden rounded-card bg-surface">
          {items.map((line, index) => (
            <ItemRow
              key={line.id}
              {...rowProps(line)}
              number={index + 1}
              nameRef={focusRef(line.id)}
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
              <ChargeRow key={line.id} {...rowProps(line)} priceRef={focusRef(line.id)} />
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

      {loaded.bill.status === 'draft' && (
        <DeleteBillButton
          billId={billId}
          backTo="/"
          beforeDelete={async () => {
            const last = pending.current;
            pending.current = null;
            if (last) await persist(billId, billedAt, last);
          }}
        />
      )}

      <LineOptions
        line={optionsLine ?? null}
        canJoin={optionsLine ? nextInGroup(state.lines, optionsLine.id) !== undefined : false}
        canDelete={optionsLine?.kind !== 'item' || items.length > 1}
        onClose={() => {
          setOptionsFor(null);
        }}
        onChecked={() => {
          if (optionsLine) updateLine(optionsLine.id, {});
        }}
        onSplit={() => {
          if (!optionsLine) return;
          const split = splitLine(state.lines, optionsLine.id);
          changeLines(() => split.lines);
          setFocusId(split.newId);
        }}
        onJoin={() => {
          if (optionsLine) joinLine(optionsLine);
        }}
        onDelete={() => {
          if (optionsLine) deleteLine(optionsLine.id);
        }}
      />
    </Screen>
  );
}

function ScanSummary({
  found,
  toCheck,
  backupReader,
}: {
  found: number;
  toCheck: number;
  backupReader: boolean;
}) {
  let text: ReactNode;
  if (found === 0) {
    text = 'NoDues couldn’t find the items on this bill. Type them in below, using the photo.';
  } else if (toCheck > 0) {
    text = (
      <>
        <span className="font-semibold text-warning">
          {toCheck === 1 ? '1 line' : `${String(toCheck)} lines`} to check.
        </span>{' '}
        Compare {toCheck === 1 ? 'it' : 'them'} with the photo, then fix or confirm.
      </>
    );
  } else {
    text = 'Tap a line to see it on the photo. Fix anything that was misread.';
  }
  return (
    <p className="mb-2 px-1 text-subhead text-label-2">
      {text}
      {backupReader && ' It was read with the backup reader, so look over every line.'}
    </p>
  );
}

/** The footer's sum: checked against the printed total when there is one. */
function TotalSummary({
  state,
  itemCount,
  totalPaise,
}: {
  state: EditorState;
  itemCount: number;
  totalPaise: number;
}) {
  const printed = printedTotalOf(state);
  const result = checkTotal(totalPaise, printed ?? null);
  const counts = (
    <span className="text-subhead text-label-2">
      {itemCount === 1 ? '1 item' : `${String(itemCount)} items`}
    </span>
  );
  const amount = (
    <span className="money text-title-3 font-semibold" aria-label="Bill total">
      {formatInr(totalPaise)}
    </span>
  );

  if (result.status === 'unknown') {
    return (
      <div className="mb-2 flex items-baseline justify-between gap-4">
        {counts}
        {amount}
      </div>
    );
  }
  if (result.status === 'match') {
    return (
      <div className="mb-2 flex items-center justify-between gap-4">
        <span className="flex items-center gap-1.5 text-subhead font-medium text-accent">
          <CircleCheck aria-hidden size={18} strokeWidth={2.25} />
          Lines add up to the printed total
        </span>
        {amount}
      </div>
    );
  }
  return (
    <div className="mb-2 flex items-center justify-between gap-4">
      <span className="min-w-0">
        <span className="flex items-center gap-1.5 text-subhead font-semibold text-warning">
          <TriangleAlert aria-hidden size={18} strokeWidth={2.25} />
          <span className="money">
            {formatInr(result.gapPaise)} {result.status === 'short' ? 'short of' : 'over'} the
            printed total
          </span>
        </span>
        <span className="money block text-footnote text-label-2">
          Bill says {formatInr(printed ?? 0)}
        </span>
      </span>
      {amount}
    </div>
  );
}

const inputClass =
  'min-h-11 min-w-0 bg-transparent text-body placeholder:text-label-3 focus-visible:outline-none aria-invalid:text-danger';

/** Doubtful numbers get an amber underline. */
const doubtfulNumber = 'border-b-2 border-warning';

interface RowProps {
  line: EditorLine;
  showErrors: boolean;
  /** Why the line is marked to check, or null. */
  note: string | null;
  selected: boolean;
  onSelect: () => void;
  onChange: (patch: Partial<EditorLine>) => void;
  onChecked: () => void;
  onOptions: () => void;
}

function OptionsButton({ label, onOptions }: { label: string; onOptions: () => void }) {
  return (
    <button
      type="button"
      onClick={onOptions}
      aria-label={`Options for ${label}`}
      className="grid h-11 w-11 shrink-0 place-items-center text-label-2 transition-opacity active:opacity-50"
    >
      <Ellipsis aria-hidden size={20} />
    </button>
  );
}

function CheckNote({ id, note, onChecked }: { id: string; note: string; onChecked: () => void }) {
  return (
    <div className="flex items-start gap-2 pr-2 pb-1">
      <TriangleAlert aria-hidden size={16} className="mt-0.5 shrink-0 text-warning" />
      <p id={id} className="min-w-0 flex-1 py-0.5 text-footnote text-warning">
        {note}
      </p>
      <button
        type="button"
        onClick={onChecked}
        className="-my-2.5 min-h-11 shrink-0 px-2 text-footnote font-semibold text-accent active:opacity-60"
      >
        Looks right
      </button>
    </div>
  );
}

function rowClass(selected: boolean) {
  return `transition-colors duration-200 ${selected ? 'bg-accent-tint' : ''}`;
}

interface ItemRowProps extends RowProps {
  number: number;
  nameRef: (el: HTMLInputElement | null) => void;
}

function ItemRow({
  line,
  number,
  showErrors,
  note,
  selected,
  nameRef,
  onSelect,
  onChange,
  onChecked,
  onOptions,
}: ItemRowProps) {
  const noteId = useId();
  const problems = lineProblems(line);
  const label = line.name.trim() || `item ${String(number)}`;
  const priceTyped = line.price.trim() !== '';
  const badPrice = problems.includes('price') && (showErrors || priceTyped);
  const amount = lineAmount(line);

  return (
    <li onFocus={onSelect} className={`py-1 pl-4 ${rowClass(selected)}`}>
      <div className="flex items-center gap-1">
        <input
          ref={nameRef}
          value={line.name}
          maxLength={200}
          onChange={(e) => {
            onChange({ name: e.target.value });
          }}
          aria-label={`Name of item ${String(number)}`}
          aria-invalid={showErrors && problems.includes('name')}
          placeholder={showErrors && problems.includes('name') ? 'Name needed' : 'Item name'}
          autoCapitalize="words"
          autoComplete="off"
          enterKeyHint="next"
          className={`${inputClass} flex-1 font-medium aria-invalid:placeholder:text-danger`}
        />
        <OptionsButton label={label} onOptions={onOptions} />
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
            aria-describedby={note ? noteId : undefined}
            inputMode="decimal"
            placeholder="0.00"
            autoComplete="off"
            enterKeyHint="done"
            className={`${inputClass} money w-24 text-right text-label ${note ? doubtfulNumber : ''}`}
          />
        </label>
      </div>
      {line.qty > 1 && amount !== null && (
        <p className="money pr-4 pb-2 text-right text-subhead text-label-2">
          {String(line.qty)} for {formatInr(amount)}
        </p>
      )}
      {note && <CheckNote id={noteId} note={note} onChecked={onChecked} />}
    </li>
  );
}

interface ChargeRowProps extends RowProps {
  priceRef: (el: HTMLInputElement | null) => void;
}

function ChargeRow({
  line,
  showErrors,
  note,
  selected,
  priceRef,
  onSelect,
  onChange,
  onChecked,
  onOptions,
}: ChargeRowProps) {
  const noteId = useId();
  const problems = lineProblems(line);
  const badPrice = problems.includes('price') && (showErrors || line.price.trim() !== '');
  const kindLabel = chargeLabels[line.kind as ChargeKind];
  const label = line.name.trim() || kindLabel;

  return (
    <li onFocus={onSelect} className={`pl-4 ${rowClass(selected)}`}>
      <div className="flex items-center gap-2">
        <input
          value={line.name}
          maxLength={200}
          onChange={(e) => {
            onChange({ name: e.target.value });
          }}
          aria-label={`${kindLabel} name`}
          aria-invalid={showErrors && problems.includes('name')}
          placeholder={kindLabel}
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
              line.negative
                ? 'Round-off subtracts. Make it add'
                : 'Round-off adds. Make it subtract'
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
            aria-describedby={note ? noteId : undefined}
            inputMode="decimal"
            placeholder="0.00"
            autoComplete="off"
            className={`${inputClass} money w-24 text-right text-label ${note ? doubtfulNumber : ''}`}
          />
        </label>
        <OptionsButton label={label} onOptions={onOptions} />
      </div>
      {note && <CheckNote id={noteId} note={note} onChecked={onChecked} />}
    </li>
  );
}

interface LineOptionsProps {
  line: EditorLine | null;
  canJoin: boolean;
  canDelete: boolean;
  onClose: () => void;
  onChecked: () => void;
  onSplit: () => void;
  onJoin: () => void;
  onDelete: () => void;
}

/** What can be done to one line: confirm it, split it, join it to the next, or delete it. */
function LineOptions({
  line,
  canJoin,
  canDelete,
  onClose,
  onChecked,
  onSplit,
  onJoin,
  onDelete,
}: LineOptionsProps) {
  const amount = line ? lineAmount(line) : null;
  const act = (action: () => void) => () => {
    action();
    onClose();
  };
  const option =
    'flex min-h-12 w-full items-center gap-3 px-4 py-2.5 text-left text-body active:bg-fill disabled:text-label-3 disabled:active:bg-transparent';

  return (
    <Sheet
      open={line !== null}
      onClose={onClose}
      title={line?.name.trim() || (line?.kind === 'item' ? 'This item' : 'This charge')}
      subtitle={amount !== null ? <span className="money">{formatInr(amount)}</span> : undefined}
    >
      <ul className="divide-y divide-separator overflow-hidden rounded-card bg-surface">
        {line && needsCheck(line) && (
          <li>
            <button type="button" onClick={act(onChecked)} className={option}>
              <CircleCheck aria-hidden size={20} className="text-accent" />
              Mark as checked
            </button>
          </li>
        )}
        <li>
          <button type="button" onClick={act(onSplit)} className={option}>
            <Split aria-hidden size={20} className="text-accent" />
            <span className="flex-1">
              Split into two lines
              <span className="block text-footnote text-label-2">
                For two things read as one. Adds an empty line under it.
              </span>
            </span>
          </button>
        </li>
        <li>
          <button type="button" onClick={act(onJoin)} disabled={!canJoin} className={option}>
            <Merge aria-hidden size={20} className={canJoin ? 'text-accent' : ''} />
            <span className="flex-1">
              Join with the next line
              <span className="block text-footnote text-label-2">
                For one thing read as two. Adds the amounts together.
              </span>
            </span>
          </button>
        </li>
      </ul>
      {canDelete && (
        <ul className="mt-4 overflow-hidden rounded-card bg-surface">
          <li>
            <button type="button" onClick={act(onDelete)} className={`${option} text-danger`}>
              <Trash2 aria-hidden size={20} />
              Delete line
            </button>
          </li>
        </ul>
      )}
    </Sheet>
  );
}
