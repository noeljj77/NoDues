import { Dexie, type EntityTable, type Table } from 'dexie';
import type { Assignment, BillLine, Id, Paise, Person } from '../domain/types.ts';
import type { OcrResult } from '../ocr/types.ts';
import { outboxMiddleware, type OutboxEntry } from '../sync/outbox.ts';

/** The owner id of rows made with no account. Signing in adopts them into the account. */
export const LOCAL_OWNER_ID: Id = 'local';

let ownerId: Id = LOCAL_OWNER_ID;

/** Who new bills and people belong to: the signed-in account, or {@link LOCAL_OWNER_ID}. */
export const currentOwnerId = (): Id => ownerId;

/** Set by sync when an account signs in or out. */
export function setCurrentOwnerId(id: Id | null): void {
  ownerId = id ?? LOCAL_OWNER_ID;
}

export type BillStatus = 'draft' | 'sent' | 'settled';
export type OcrEngineName = 'paddle' | 'tesseract';

export interface BillRecord {
  id: Id;
  ownerId: Id;
  title: string;
  restaurant: string | null;
  /** ISO date-time the meal was billed. */
  billedAt: string;
  payerPersonId: Id;
  printedTotalPaise: Paise | null;
  status: BillStatus;
  /** Photos live in their own table; this points at one. */
  photoId: Id | null;
  ocrEngine: OcrEngineName | null;
  createdAt: string;
  updatedAt: string;
  /**
   * What people had paid when they were taken off the bill, by person, so it comes back if they
   * are added again. Kept on this phone and in backups.
   */
  removedPayments?: Record<Id, PaidDetails>;
}

/** What someone has paid towards a bill. */
export type PaidDetails = Pick<BillPersonRecord, 'paidAt' | 'paidPaise' | 'earlierPayments'>;

export type BillLineRecord = BillLine;
export type PersonRecord = Person;

/** One time someone paid, and what their share was then. */
export interface Payment {
  paidAt: string;
  paidPaise: Paise | null;
}

export interface BillPersonRecord {
  billId: Id;
  personId: Id;
  /** Order the person was added to this bill. The split engine breaks ties with it. */
  position: number;
  paidAt: string | null;
  /** What their share was when they paid. Missing on bills paid before this was kept. */
  paidPaise?: Paise | null;
  /**
   * What `paidAt` and `paidPaise` were before each top-up, oldest first, so a top-up can be
   * taken back without losing what was paid before it. Kept on this phone and in backups.
   */
  earlierPayments?: Payment[];
}

/** An assignment, with its bill id so a whole bill's assignments load in one query. */
export interface AssignmentRecord extends Assignment {
  billId: Id;
}

export interface PhotoRecord {
  id: Id;
  billId: Id;
  /**
   * The photo's bytes. Stored as raw bytes rather than a Blob: Safari can't store Blobs in
   * IndexedDB in Private Browsing.
   */
  bytes: ArrayBuffer;
  /** Its MIME type, such as image/jpeg. */
  type: string;
  width: number;
  height: number;
  /** What the reader found on it, kept so the review screen can point at each line. */
  ocr?: OcrResult | null;
  createdAt: string;
}

export interface SettingRecord {
  key: string;
  value: unknown;
}

export class NoDuesDB extends Dexie {
  bills!: EntityTable<BillRecord, 'id'>;
  billLines!: EntityTable<BillLineRecord, 'id'>;
  people!: EntityTable<PersonRecord, 'id'>;
  billPeople!: Table<BillPersonRecord, [Id, Id]>;
  assignments!: Table<AssignmentRecord, [Id, Id]>;
  photos!: EntityTable<PhotoRecord, 'id'>;
  settings!: EntityTable<SettingRecord, 'key'>;
  outbox!: EntityTable<OutboxEntry, 'id'>;

  /**
   * `recordChanges` queues every write to a synced table in the outbox. Off only for the
   * connection that writes rows arriving from the account.
   */
  constructor(name = 'nodues', { recordChanges = true } = {}) {
    super(name);
    if (recordChanges) this.use(outboxMiddleware);
    this.version(1).stores({
      bills: 'id, status, billedAt, updatedAt',
      billLines: 'id, billId, [billId+position]',
      people: 'id, name, lastUsedAt',
      billPeople: '[billId+personId], billId, personId, [billId+position]',
      assignments: '[lineId+personId], billId, lineId, personId',
      photos: 'id, billId',
      settings: 'key',
    });
    // Rows changed on this phone and not yet sent to the account.
    this.version(2).stores({ outbox: 'id, table' });
  }
}
