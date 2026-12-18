import type { Id } from '../domain/types.ts';
import type { NoDuesDB, PersonRecord } from './schema.ts';

export class FriendNameTaken extends Error {
  constructor(name: string) {
    super(`You already have a friend called ${name}.`);
  }
}

const tidyName = (name: string) => name.trim().replace(/\s+/g, ' ');

/**
 * Renames a friend and sets their UPI ID (null for none). Names stay unique among saved
 * friends, because bills find friends by name.
 */
export async function updateFriend(
  db: NoDuesDB,
  id: Id,
  changes: Pick<PersonRecord, 'name' | 'upiId'>,
): Promise<void> {
  const name = tidyName(changes.name);
  if (name === '') throw new Error('A name is needed.');
  await db.transaction('rw', db.people, async () => {
    const key = name.toLowerCase();
    const clash = await db.people
      .filter((p) => !p.isSelf && p.id !== id && p.name.trim().toLowerCase() === key)
      .first();
    if (clash && !clash.forgotten) throw new FriendNameTaken(clash.name);
    await db.people.update(id, { name, upiId: changes.upiId });
  });
}

/**
 * Takes a friend off the Friends list. Their record stays so past bills still show their name;
 * adding them to a bill again brings them back.
 */
export async function forgetFriend(db: NoDuesDB, id: Id): Promise<void> {
  await db.people.update(id, { forgotten: true });
}

/** Undoes `forgetFriend`. */
export async function rememberFriend(db: NoDuesDB, id: Id): Promise<void> {
  await db.people.update(id, { forgotten: false });
}
