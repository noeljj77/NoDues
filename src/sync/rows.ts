import type { BBox, LineKind, LineSource } from '../domain/types.ts';
import type {
  AssignmentRecord,
  BillLineRecord,
  BillPersonRecord,
  BillRecord,
  BillStatus,
  OcrEngineName,
  PersonRecord,
  PhotoRecord,
} from '../db/schema.ts';
import type { OcrResult } from '../ocr/types.ts';
import { SYNCED_TABLES, type RowKey, type SyncedTable } from './outbox.ts';

/**
 * How rows look in the account's database: snake_case, timestamps as Postgres returns them,
 * and deleted rows kept with `deleted_at` so other phones learn they're gone.
 */
export type RemoteTable =
  'people' | 'bills' | 'bill_lines' | 'bill_people' | 'assignments' | 'photos';

export type RemoteRow = Record<string, unknown>;

/** Columns naming one row. */
export type RemoteKey = Record<string, string>;

export const REMOTE_TABLE: Record<SyncedTable, RemoteTable> = {
  people: 'people',
  bills: 'bills',
  billLines: 'bill_lines',
  billPeople: 'bill_people',
  assignments: 'assignments',
  photos: 'photos',
};

/** The order rows are sent and fetched in: parents first. */
export const SYNC_ORDER: readonly SyncedTable[] = SYNCED_TABLES;

/** The columns that name one row of each table in the account. */
export const REMOTE_KEYS: Record<RemoteTable, readonly string[]> = {
  people: ['id'],
  bills: ['id'],
  bill_lines: ['id'],
  bill_people: ['bill_id', 'person_id'],
  assignments: ['line_id', 'person_id'],
  photos: ['id'],
};

const keyColumns = (table: SyncedTable) => REMOTE_KEYS[REMOTE_TABLE[table]];

/** The key columns of a row in `table`, from its local key. */
export function remoteKey(table: SyncedTable, key: RowKey): RemoteKey {
  const columns = keyColumns(table);
  const parts = typeof key === 'string' ? [key] : key;
  return Object.fromEntries(columns.map((c, i) => [c, String(parts[i])]));
}

/** The local key of a row from the account. */
export function localKey(table: SyncedTable, row: RemoteRow): RowKey {
  const parts = keyColumns(table).map((c) => String(row[c]));
  return parts.length === 1 ? (parts[0] ?? '') : parts;
}

/** Where a backed-up photo is stored in the bill-photos bucket. */
export const photoPath = (userId: string, photoId: string) => `${userId}/${photoId}.jpg`;

type LocalRow =
  PersonRecord | BillRecord | BillLineRecord | BillPersonRecord | AssignmentRecord | PhotoRecord;

/** A local row as the account stores it. Photos go without their bytes, which upload apart. */
export function toRemote(table: SyncedTable, row: LocalRow, userId: string): RemoteRow {
  // Sending a row means it exists, even if another phone had deleted it.
  return { ...columnsOf(table, row, userId), deleted_at: null };
}

function columnsOf(table: SyncedTable, row: LocalRow, userId: string): RemoteRow {
  switch (table) {
    case 'people': {
      const p = row as PersonRecord;
      return {
        id: p.id,
        owner_id: userId,
        name: p.name,
        upi_id: p.upiId,
        is_self: p.isSelf,
        last_used_at: p.lastUsedAt,
        forgotten: p.forgotten === true,
      };
    }
    case 'bills': {
      const b = row as BillRecord;
      return {
        id: b.id,
        owner_id: userId,
        title: b.title,
        restaurant: b.restaurant,
        billed_at: b.billedAt,
        payer_person_id: b.payerPersonId,
        printed_total_paise: b.printedTotalPaise,
        status: b.status,
        photo_id: b.photoId,
        ocr_engine: b.ocrEngine,
        created_at: b.createdAt,
        updated_at: b.updatedAt,
      };
    }
    case 'billLines': {
      const l = row as BillLineRecord;
      return {
        id: l.id,
        bill_id: l.billId,
        position: l.position,
        kind: l.kind,
        name: l.name,
        qty: l.qty,
        unit_paise: l.unitPaise,
        amount_paise: l.amountPaise,
        confidence: l.confidence,
        bbox: l.bbox,
        source: l.source,
      };
    }
    case 'billPeople': {
      const bp = row as BillPersonRecord;
      return {
        bill_id: bp.billId,
        person_id: bp.personId,
        position: bp.position,
        paid_at: bp.paidAt,
        paid_paise: bp.paidPaise ?? null,
      };
    }
    case 'assignments': {
      const a = row as AssignmentRecord;
      return {
        line_id: a.lineId,
        person_id: a.personId,
        bill_id: a.billId,
        shares: a.shares,
      };
    }
    case 'photos': {
      const ph = row as PhotoRecord;
      return {
        id: ph.id,
        bill_id: ph.billId,
        type: ph.type,
        width: ph.width,
        height: ph.height,
        ocr: ph.ocr ?? null,
        created_at: ph.createdAt,
      };
    }
  }
}

/** Postgres timestamps ("…+00:00", microseconds) as the ISO strings the app stores and sorts. */
function iso(value: unknown): string {
  return new Date(String(value)).toISOString();
}
const isoOrNull = (value: unknown) => (value === null || value === undefined ? null : iso(value));
const str = (value: unknown) => String(value);
const strOrNull = (value: unknown) => (value === null || value === undefined ? null : str(value));
const num = (value: unknown) => Number(value);
const numOrNull = (value: unknown) => (value === null || value === undefined ? null : num(value));

/** A photo row from the account, still without its bytes. */
export type RemotePhoto = Omit<PhotoRecord, 'bytes'>;

/** A row from the account as the app stores it. */
export function fromRemote(
  table: SyncedTable,
  r: RemoteRow,
): Exclude<LocalRow, PhotoRecord> | RemotePhoto {
  switch (table) {
    case 'people': {
      const p: PersonRecord = {
        id: str(r.id),
        ownerId: str(r.owner_id),
        name: str(r.name),
        upiId: strOrNull(r.upi_id),
        isSelf: r.is_self === true,
        lastUsedAt: isoOrNull(r.last_used_at),
      };
      if (r.forgotten === true) p.forgotten = true;
      return p;
    }
    case 'bills':
      return {
        id: str(r.id),
        ownerId: str(r.owner_id),
        title: str(r.title),
        restaurant: strOrNull(r.restaurant),
        billedAt: iso(r.billed_at),
        payerPersonId: str(r.payer_person_id),
        printedTotalPaise: numOrNull(r.printed_total_paise),
        status: str(r.status) as BillStatus,
        photoId: strOrNull(r.photo_id),
        ocrEngine: strOrNull(r.ocr_engine) as OcrEngineName | null,
        createdAt: iso(r.created_at),
        updatedAt: iso(r.updated_at),
      } satisfies BillRecord;
    case 'billLines':
      return {
        id: str(r.id),
        billId: str(r.bill_id),
        position: num(r.position),
        kind: str(r.kind) as LineKind,
        name: str(r.name),
        qty: num(r.qty),
        unitPaise: numOrNull(r.unit_paise),
        amountPaise: num(r.amount_paise),
        confidence: num(r.confidence),
        bbox: (r.bbox ?? null) as BBox | null,
        source: str(r.source) as LineSource,
      } satisfies BillLineRecord;
    case 'billPeople':
      return {
        billId: str(r.bill_id),
        personId: str(r.person_id),
        position: num(r.position),
        paidAt: isoOrNull(r.paid_at),
        ...(r.paid_paise != null && { paidPaise: num(r.paid_paise) }),
      } satisfies BillPersonRecord;
    case 'assignments':
      return {
        lineId: str(r.line_id),
        personId: str(r.person_id),
        billId: str(r.bill_id),
        shares: num(r.shares),
      } satisfies AssignmentRecord;
    case 'photos':
      return {
        id: str(r.id),
        billId: str(r.bill_id),
        type: str(r.type),
        width: num(r.width),
        height: num(r.height),
        ocr: (r.ocr ?? null) as OcrResult | null,
        createdAt: iso(r.created_at),
      } satisfies RemotePhoto;
  }
}
