import { Dexie, type EntityTable, type Table } from 'dexie';
import type { Assignment, BillLine, Id, Paise, Person } from '../domain/types.ts';
import type { OcrResult } from '../ocr/types.ts';

/** The owner id used before accounts exist. Rows get the real user id when sync arrives. */
export const LOCAL_OWNER_ID: Id = 'local';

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
}

export type BillLineRecord = BillLine;
export type PersonRecord = Person;

export interface BillPersonRecord {
  billId: Id;
  personId: Id;
  /** Order the person was added to this bill. The split engine breaks ties with it. */
  position: number;
  paidAt: string | null;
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

  constructor(name = 'nodues') {
    super(name);
    this.version(1).stores({
      bills: 'id, status, billedAt, updatedAt',
      billLines: 'id, billId, [billId+position]',
      people: 'id, name, lastUsedAt',
      billPeople: '[billId+personId], billId, personId, [billId+position]',
      assignments: '[lineId+personId], billId, lineId, personId',
      photos: 'id, billId',
      settings: 'key',
    });
  }
}
