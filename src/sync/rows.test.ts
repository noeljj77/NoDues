import { describe, expect, it } from 'vitest';
import { fromRemote, localKey, remoteKey, toRemote } from './rows.ts';

const USER = 'aaaaaaaa-0000-4000-8000-000000000001';

describe('rows for the account', () => {
  it('turn Postgres timestamps back into the ISO strings the app sorts by', () => {
    const remote: Record<string, unknown> = {
      ...toRemote(
        'bills',
        {
          id: 'b1',
          ownerId: 'local',
          title: 'Dosa Corner',
          restaurant: 'Dosa Corner',
          billedAt: '2026-12-18T13:00:00.000Z',
          payerPersonId: 'p1',
          printedTotalPaise: 111300,
          status: 'settled',
          photoId: null,
          ocrEngine: 'paddle',
          createdAt: '2026-12-18T13:00:00.000Z',
          updatedAt: '2026-12-18T13:05:00.000Z',
        },
        USER,
      ),
      billed_at: '2026-12-18T13:00:00+00:00',
      updated_at: '2026-12-18T13:05:00.123456+00:00',
    };
    expect(remote['owner_id']).toBe(USER);
    expect(fromRemote('bills', remote)).toMatchObject({
      ownerId: USER,
      billedAt: '2026-12-18T13:00:00.000Z',
      updatedAt: '2026-12-18T13:05:00.123Z',
      printedTotalPaise: 111300,
      status: 'settled',
    });
  });

  it('keep signed paise, paid dates and forgotten friends', () => {
    const line = {
      id: 'l1',
      billId: 'b1',
      position: 2,
      kind: 'discount' as const,
      name: 'Discount',
      qty: 1,
      unitPaise: null,
      amountPaise: -5050,
      confidence: 0.93,
      bbox: { x: 0.1, y: 0.2, w: 0.5, h: 0.05 },
      source: 'ocr' as const,
    };
    expect(fromRemote('billLines', toRemote('billLines', line, USER))).toEqual(line);

    const bp = { billId: 'b1', personId: 'p2', position: 1, paidAt: '2026-12-18T14:00:00.000Z' };
    expect(fromRemote('billPeople', toRemote('billPeople', bp, USER))).toEqual(bp);

    const friend = {
      id: 'p2',
      ownerId: USER,
      name: 'Asha',
      upiId: 'asha@okaxis',
      isSelf: false,
      lastUsedAt: null,
      forgotten: true,
    };
    expect(fromRemote('people', toRemote('people', friend, USER))).toEqual(friend);
  });

  it('name rows by their key columns', () => {
    expect(remoteKey('assignments', ['l1', 'p1'])).toEqual({ line_id: 'l1', person_id: 'p1' });
    expect(remoteKey('bills', 'b1')).toEqual({ id: 'b1' });
    expect(localKey('billPeople', { bill_id: 'b1', person_id: 'p1' })).toEqual(['b1', 'p1']);
    expect(localKey('people', { id: 'p1' })).toBe('p1');
  });
});
