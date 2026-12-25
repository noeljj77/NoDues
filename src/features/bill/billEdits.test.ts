import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  addPersonToBill,
  createDraftBill,
  loadBill,
  saveLines,
  setLineAssignees,
} from '../../db/bills.ts';
import { NoDuesDB } from '../../db/schema.ts';
import type { EditorLine } from '../../domain/types.ts';
import { newId } from '../../lib/ids.ts';
import { afterSaving, BillEditor, saveEdits, startEdits, type BillEdits } from './billEdits.ts';
import { blankItem, toDraftLines } from './lineEditor.ts';

let db: NoDuesDB;
beforeEach(() => {
  db = new NoDuesDB(`test-${newId()}`);
});
afterEach(async () => {
  await db.delete();
});

const typed = (name: string, price: string): EditorLine => ({ ...blankItem(), name, price });

/** A bill with Dosa ₹300 and Coffee ₹200, open on two items screens. */
async function openTwice() {
  const billId = await createDraftBill(db);
  const [dosa, coffee] = [typed('Dosa', '300'), typed('Coffee', '200')];
  await saveLines(db, billId, toDraftLines([dosa, coffee]));
  const open = async () => {
    const loaded = await loadBill(db, billId);
    if (!loaded) throw new Error('bill missing');
    return startEdits(loaded);
  };
  return { billId, dosa, coffee, open, older: await open(), newer: await open() };
}

const setPrice = (edits: BillEdits, id: string, price: string): BillEdits => ({
  ...edits,
  lines: edits.lines.map((l) => (l.id === id ? { ...l, price } : l)),
});
const without = (edits: BillEdits, id: string): BillEdits => ({
  ...edits,
  lines: edits.lines.filter((l) => l.id !== id),
});
const shown = (fields: { lines: EditorLine[] } | null) =>
  fields?.lines.map((l) => `${l.name} ${l.price}`);

describe('editing one bill in two tabs', () => {
  it('keeps the other tab’s price when this one changes something else', async () => {
    const { billId, coffee, older, newer } = await openTwice();
    await saveEdits(db, billId, setPrice(newer, coffee.id, '280'));
    const renamed = { ...older, restaurant: 'Udupi' };
    const saved = await saveEdits(db, billId, renamed);
    expect(saved?.restaurant).toBe('Udupi');
    expect(shown(saved)).toEqual(['Dosa 300.00', 'Coffee 280.00']);
    // The older tab then shows it too.
    if (!saved) throw new Error('not saved');
    expect(shown(afterSaving(renamed, renamed, saved))).toEqual(['Dosa 300.00', 'Coffee 280.00']);
  });

  it('keeps lines the other tab added, and doesn’t bring back ones it deleted', async () => {
    const { billId, dosa, coffee, older, newer } = await openTwice();
    const other = without(newer, coffee.id);
    await saveEdits(db, billId, { ...other, lines: [...other.lines, typed('Vada', '90')] });
    const saved = await saveEdits(db, billId, setPrice(older, dosa.id, '350'));
    expect(shown(saved)).toEqual(['Dosa 350.00', 'Vada 90.00']);
  });

  it('lets this tab’s own edits win, including a delete', async () => {
    const { billId, dosa, coffee, older, newer } = await openTwice();
    await saveEdits(db, billId, setPrice(setPrice(newer, dosa.id, '310'), coffee.id, '280'));
    const saved = await saveEdits(db, billId, without(setPrice(older, dosa.id, '350'), coffee.id));
    expect(shown(saved)).toEqual(['Dosa 350.00']);
  });

  it('keeps who had what, and writes nothing when nothing was changed', async () => {
    const { billId, dosa, older } = await openTwice();
    const bea = await addPersonToBill(db, billId, 'Bea');
    await setLineAssignees(db, billId, dosa.id, [bea]);
    const before = await loadBill(db, billId);
    await saveEdits(db, billId, older);
    expect(await loadBill(db, billId)).toEqual(before);
  });
});

describe('typing while a save is under way', () => {
  it('keeps what was typed, added and deleted since, exactly as typed', async () => {
    const { billId, dosa, coffee, older } = await openTwice();
    const vada = typed('Vada', '90');
    const sent = { ...setPrice(older, dosa.id, '35'), restaurant: 'Udupi ' };
    const withVada = { ...sent, lines: [...sent.lines, vada] };
    const saved = await saveEdits(db, billId, withVada);
    if (!saved) throw new Error('not saved');
    const now = {
      ...without(without(setPrice(withVada, dosa.id, '350'), coffee.id), vada.id),
      printedTotal: '5oo',
    };
    now.lines = [...now.lines, blankItem()];
    const next = afterSaving(now, withVada, saved);
    expect(shown(next)).toEqual(['Dosa 350', ' ']);
    expect(next).toMatchObject({ restaurant: 'Udupi ', printedTotal: '5oo' });
    expect(shown(await saveEdits(db, billId, next))).toEqual(['Dosa 350.00']);
  });

  it('saves a deleted line again when the delete is undone', async () => {
    const { billId, coffee, older } = await openTwice();
    const deleted = without(older, coffee.id);
    const saved = await saveEdits(db, billId, deleted);
    if (!saved) throw new Error('not saved');
    const now = afterSaving(deleted, deleted, saved);
    expect(shown(now.base)).toEqual(['Dosa 300.00']);
    const undone = { ...now, lines: older.lines };
    expect(shown(await saveEdits(db, billId, undone))).toEqual(['Dosa 300.00', 'Coffee 200.00']);
  });

  it('undoes a delete, or a price, even while the change is still being saved', async () => {
    const { billId, dosa, coffee } = await openTwice();
    const loaded = await loadBill(db, billId);
    if (!loaded) throw new Error('bill missing');
    const screen: BillEdits[] = [];
    const editor = new BillEditor(db, billId, loaded);
    editor.subscribe(() => screen.push(editor.current()));
    const before = editor.edits.lines;
    editor.change((e) => without(setPrice(e, dosa.id, '350'), coffee.id));
    const first = editor.save();
    editor.change((e) => ({ ...e, lines: before }));
    await Promise.all([first, editor.save()]);
    expect(shown(editor.edits)).toEqual(['Dosa 300.00', 'Coffee 200.00']);
    expect((await loadBill(db, billId))?.lines.map((l) => l.amountPaise)).toEqual([30000, 20000]);
    expect(screen.at(-1)).toBe(editor.edits);
    expect(editor.unsaved).toBe(false);
  });

  it('gives up quietly when the bill has been deleted', async () => {
    const { billId, older } = await openTwice();
    await db.bills.delete(billId);
    expect(await saveEdits(db, billId, { ...older, restaurant: 'Udupi' })).toBeNull();
  });
});
