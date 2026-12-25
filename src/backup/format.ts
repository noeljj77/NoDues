import type { BBox, EditorLine, LineKind, LineSource, Paise } from '../domain/types.ts';
import type { UnfinishedLine } from '../db/bills.ts';
import type {
  AssignmentRecord,
  BillLineRecord,
  BillPersonRecord,
  BillRecord,
  PaidDetails,
  Payment,
  PersonRecord,
  PhotoRecord,
} from '../db/schema.ts';
import type { OcrLine, OcrResult, OcrWord } from '../ocr/types.ts';
import { validateUpiId } from '../upi/index.ts';

/** Raise this when an older NoDues could no longer read the file properly. */
export const BACKUP_VERSION = 1;
export const DATA_FILE = 'nodues.json';

export type BackupPerson = Omit<PersonRecord, 'ownerId'>;

export interface BackupPhoto extends Omit<PhotoRecord, 'bytes' | 'billId'> {
  /** Where its picture is in the .zip. */
  file: string;
}

export interface BackupBill {
  bill: Omit<BillRecord, 'ownerId'>;
  lines: Omit<BillLineRecord, 'billId'>[];
  people: Omit<BillPersonRecord, 'billId'>[];
  assignments: Omit<AssignmentRecord, 'billId'>[];
  unfinished: UnfinishedLine[];
  photo: BackupPhoto | null;
}

export interface BackupData {
  app: 'NoDues';
  version: number;
  createdAt: string;
  people: BackupPerson[];
  bills: BackupBill[];
}

/** A problem worth telling the person about, in words for the screen. */
export class BackupError extends Error {}

const damaged = () =>
  new BackupError('This backup is damaged and can’t be read. Nothing on this phone was changed.');

type Json = Record<string, unknown>;

/** Every value is checked: the file has been outside the app, and bad money must never get in. */
function check<T>(value: unknown, test: (v: unknown) => v is T): T {
  if (!test(value)) throw damaged();
  return value;
}
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null;
const isText = (v: unknown): v is string => typeof v === 'string';
const isId = (v: unknown): v is string => isText(v) && v !== '' && v.length <= 100;
const isDate = (v: unknown): v is string => isText(v) && !Number.isNaN(Date.parse(v));
const isFlag = (v: unknown): v is boolean => typeof v === 'boolean';
const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isPaise = (v: unknown): v is Paise => Number.isSafeInteger(v);
const isCount = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;
const isPositive = (v: unknown): v is number => isCount(v) && v > 0;
const oneOf =
  <T extends string>(...options: T[]) =>
  (v: unknown): v is T =>
    options.includes(v as T);
const orNull =
  <T>(test: (v: unknown) => v is T) =>
  (v: unknown): v is T | null =>
    v === null || test(v);
const list = <T>(value: unknown, read: (item: Json) => T): T[] => {
  if (!Array.isArray(value)) throw damaged();
  return value.map((item) => read(check(item, isObject)));
};

const isKind = oneOf<LineKind>('item', 'tax', 'service', 'discount', 'roundoff', 'other');
const isSource = oneOf<LineSource>('ocr', 'manual');
const isEngine = oneOf('paddle', 'tesseract');

const readBox = (v: Json): BBox => ({
  x: check(v.x, isNumber),
  y: check(v.y, isNumber),
  w: check(v.w, isNumber),
  h: check(v.h, isNumber),
});
const readBoxOrNull = (v: unknown) => (v === null ? null : readBox(check(v, isObject)));

const readPerson = (v: Json): BackupPerson => {
  const upi = validateUpiId(isText(v.upiId) ? v.upiId : '');
  return {
    id: check(v.id, isId),
    name: check(v.name, isText),
    upiId: upi.ok ? upi.value : null,
    isSelf: check(v.isSelf, isFlag),
    lastUsedAt: check(v.lastUsedAt, orNull(isDate)),
    forgotten: v.forgotten === true,
  };
};

const readEditorLine = (v: Json): EditorLine => {
  const line: EditorLine = {
    id: check(v.id, isId),
    kind: check(v.kind, isKind),
    name: check(v.name, isText),
    qty: check(v.qty, isPositive),
    price: check(v.price, isText),
    negative: check(v.negative, isFlag),
  };
  if (v.origin === undefined) return line;
  const origin = check(v.origin, isObject);
  return {
    ...line,
    origin: {
      confidence: check(origin.confidence, isNumber),
      bbox: readBoxOrNull(origin.bbox),
      source: check(origin.source, isSource),
    },
  };
};

const readWord = (v: Json): OcrWord => ({
  text: check(v.text, isText),
  confidence: check(v.confidence, isNumber),
  bbox: readBox(check(v.bbox, isObject)),
});
const readOcrLine = (v: Json): OcrLine => ({ ...readWord(v), words: list(v.words, readWord) });
const readOcr = (v: Json): OcrResult => ({
  engine: check(v.engine, isEngine),
  lines: list(v.lines, readOcrLine),
  angle: check(v.angle, isNumber),
  width: check(v.width, isNumber),
  height: check(v.height, isNumber),
  ms: check(v.ms, isNumber),
});

/** What the reader found only helps point at lines, so a bill is still worth having without it. */
function readOcrOrNull(v: unknown): OcrResult | null {
  try {
    return isObject(v) ? readOcr(v) : null;
  } catch {
    return null;
  }
}

const readPhoto = (v: Json): BackupPhoto => ({
  id: check(v.id, isId),
  type: isText(v.type) && /^image\/[a-z]+$/.test(v.type) ? v.type : 'image/jpeg',
  width: check(v.width, isNumber),
  height: check(v.height, isNumber),
  ocr: readOcrOrNull(v.ocr),
  createdAt: check(v.createdAt, isDate),
  file: check(v.file, isText),
});

const readPayment = (v: Json): Payment => ({
  paidAt: check(v.paidAt, isDate),
  paidPaise: check(v.paidPaise ?? null, orNull(isPaise)),
});
/** What someone has paid. Backups made before top-ups were kept have no earlier payments. */
const readPaid = (v: Json) => ({
  paidAt: check(v.paidAt, orNull(isDate)),
  paidPaise: check(v.paidPaise ?? null, orNull(isPaise)),
  ...(v.earlierPayments !== undefined && {
    earlierPayments: list(v.earlierPayments, readPayment),
  }),
});

const readRemoved = (v: Json): Record<string, PaidDetails> =>
  Object.fromEntries(
    Object.entries(v).map(([id, paid]) => [check(id, isId), readPaid(check(paid, isObject))]),
  );

function readBill(v: Json, everyone: ReadonlySet<string>): BackupBill {
  const b = check(v.bill, isObject);
  const result: BackupBill = {
    bill: {
      id: check(b.id, isId),
      title: check(b.title, isText),
      restaurant: check(b.restaurant, orNull(isText)),
      billedAt: check(b.billedAt, isDate),
      payerPersonId: check(b.payerPersonId, isId),
      printedTotalPaise: check(b.printedTotalPaise, orNull(isPaise)),
      status: check(b.status, oneOf('draft', 'sent', 'settled')),
      photoId: check(b.photoId, orNull(isId)),
      ocrEngine: check(b.ocrEngine, orNull(isEngine)),
      createdAt: check(b.createdAt, isDate),
      updatedAt: check(b.updatedAt, isDate),
      ...(b.removedPayments !== undefined && {
        removedPayments: readRemoved(check(b.removedPayments, isObject)),
      }),
    },
    lines: list(v.lines, (l) => ({
      id: check(l.id, isId),
      position: check(l.position, isCount),
      kind: check(l.kind, isKind),
      name: check(l.name, isText),
      qty: check(l.qty, isPositive),
      unitPaise: check(l.unitPaise, orNull(isPaise)),
      amountPaise: check(l.amountPaise, isPaise),
      confidence: check(l.confidence, isNumber),
      bbox: readBoxOrNull(l.bbox),
      source: check(l.source, isSource),
    })),
    people: list(v.people, (p) => ({
      personId: check(p.personId, isId),
      position: check(p.position, isCount),
      ...readPaid(p),
    })),
    assignments: list(v.assignments, (a) => ({
      lineId: check(a.lineId, isId),
      personId: check(a.personId, isId),
      shares: check(a.shares, isPositive),
    })),
    unfinished: list(v.unfinished, (u) => ({
      index: check(u.index, isCount),
      line: readEditorLine(check(u.line, isObject)),
    })),
    photo: v.photo === null ? null : readPhoto(check(v.photo, isObject)),
  };
  const lineIds = new Set(result.lines.map((l) => l.id));
  const onBill = new Set(result.people.map((p) => p.personId));
  const whole =
    everyone.has(result.bill.payerPersonId) &&
    [...onBill].every((id) => everyone.has(id)) &&
    result.assignments.every((a) => lineIds.has(a.lineId) && onBill.has(a.personId));
  if (!whole) throw damaged();
  return result;
}

/** Checks a backup's contents from top to bottom. Throws {@link BackupError} if anything is off. */
export function parseBackup(text: string): BackupData {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw damaged();
  }
  const root = check(raw, isObject);
  if (root.app !== 'NoDues') throw new BackupError('This isn’t a NoDues backup.');
  const version = check(root.version, isPositive);
  if (version > BACKUP_VERSION) {
    throw new BackupError(
      'This backup was made by a newer NoDues. Close and reopen NoDues to update it, then try again.',
    );
  }
  const people = list(root.people, readPerson);
  const everyone = new Set(people.map((p) => p.id));
  return {
    app: 'NoDues',
    version,
    createdAt: check(root.createdAt, isDate),
    people,
    bills: list(root.bills, (b) => readBill(b, everyone)),
  };
}
