import { useCallback, useRef, useState, type SyntheticEvent } from 'react';
import { useNavigate } from 'react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { ArrowRight, Plus, X } from 'lucide-react';
import { db } from '../../db/index.ts';
import {
  addPersonToBill,
  removePersonFromBill,
  restorePerson,
  savedFriends,
  type LoadedBill,
  type RemovedPerson,
} from '../../db/bills.ts';
import { displayName } from '../../lib/names.ts';
import { Avatar } from '../../ui/Avatar.tsx';
import { Screen } from '../../ui/Screen.tsx';
import { Toast } from '../../ui/Toast.tsx';
import { buttonClass } from '../../ui/button.ts';
import { WithBill } from './useBill.tsx';

const MAX_SUGGESTIONS = 8;

export function PeopleScreen() {
  return <WithBill>{(loaded) => <People loaded={loaded} />}</WithBill>;
}

function People({ loaded }: { loaded: LoadedBill }) {
  const navigate = useNavigate();
  const billId = loaded.bill.id;
  const [name, setName] = useState('');
  const [showError, setShowError] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const [removed, setRemoved] = useState<{ name: string; person: RemovedPerson } | null>(null);
  const dismiss = useCallback(() => {
    setRemoved(null);
  }, []);

  async function remove(personId: string, personName: string) {
    const person = await removePersonFromBill(db, billId, personId);
    if (person) setRemoved({ name: personName, person });
  }

  const onBill = new Set(loaded.people.map((p) => p.id));
  const suggestions =
    useLiveQuery(() => savedFriends(db), [])
      ?.filter((p) => !onBill.has(p.id))
      .slice(0, MAX_SUGGESTIONS) ?? [];
  const friends = loaded.people.filter((p) => p.id !== loaded.bill.payerPersonId);

  async function add(event: SyntheticEvent) {
    event.preventDefault();
    const typed = name;
    if (typed.trim() === '') return;
    // Clear first, so a quick typist's next name isn't wiped when the save finishes.
    setName('');
    setShowError(false);
    inputRef.current?.focus();
    try {
      await addPersonToBill(db, billId, typed);
    } catch {
      setName((current) => current || typed);
    }
  }

  async function next() {
    if (friends.length === 0) {
      setShowError(true);
      inputRef.current?.focus();
      return;
    }
    await navigate(`/bills/${billId}/assign`);
  }

  return (
    <Screen
      title="Who’s splitting"
      back={{ to: `/bills/${billId}/lines`, label: 'Items' }}
      footer={
        <>
          {removed && (
            <Toast
              message={`Removed ${removed.name}`}
              actionLabel="Undo"
              onAction={() => {
                void restorePerson(db, removed.person);
                setRemoved(null);
              }}
              onDismiss={dismiss}
            />
          )}
          <p className="mb-2 text-subhead text-label-2">
            {friends.length === 0
              ? 'Just you so far'
              : `You and ${friends.length === 1 ? '1 friend' : `${String(friends.length)} friends`}`}
          </p>
          {showError && friends.length === 0 && (
            <p role="alert" className="mb-2 text-footnote text-danger">
              Add at least one friend to split with.
            </p>
          )}
          <button
            type="button"
            className={buttonClass('primary', 'w-full')}
            onClick={() => void next()}
          >
            Assign items
            <ArrowRight aria-hidden size={20} />
          </button>
        </>
      }
    >
      <ul
        aria-label="People on this bill"
        className="mt-2 divide-y divide-separator overflow-hidden rounded-card bg-surface"
      >
        {loaded.people.map((person, index) => {
          const isPayer = person.id === loaded.bill.payerPersonId;
          return (
            <li key={person.id} className="flex min-h-14 items-center gap-3 pl-4">
              <Avatar name={person.name || 'You'} index={index} isPayer={isPayer} />
              <div className="min-w-0 flex-1 py-2">
                <p className="truncate text-body">{displayName(person)}</p>
                {isPayer && <p className="text-footnote text-label-2">Paid the bill</p>}
              </div>
              {!isPayer && (
                <button
                  type="button"
                  aria-label={`Remove ${person.name}`}
                  onClick={() => void remove(person.id, person.name)}
                  className="grid h-11 w-11 shrink-0 place-items-center text-label-3 transition-opacity active:opacity-50"
                >
                  <X aria-hidden size={18} />
                </button>
              )}
            </li>
          );
        })}
        <li>
          <form onSubmit={(e) => void add(e)} className="flex items-center gap-2 pl-4">
            <label htmlFor="friend-name" className="sr-only">
              Friend’s name
            </label>
            <input
              ref={inputRef}
              id="friend-name"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
              }}
              placeholder="Friend’s name"
              autoCapitalize="words"
              autoComplete="off"
              enterKeyHint="done"
              className="min-h-11 min-w-0 flex-1 bg-transparent text-body placeholder:text-label-3 focus-visible:outline-none"
            />
            <button
              type="submit"
              disabled={name.trim() === ''}
              className="flex min-h-11 shrink-0 items-center gap-1 px-4 text-body font-semibold text-accent transition-opacity active:opacity-50 disabled:text-label-3"
            >
              <Plus aria-hidden size={18} strokeWidth={2.5} />
              Add
              <span className="sr-only"> friend</span>
            </button>
          </form>
        </li>
      </ul>

      {suggestions.length > 0 && (
        <section className="mt-6" aria-labelledby="recent-heading">
          <h2 id="recent-heading" className="px-4 pb-2 text-footnote text-label-2 uppercase">
            Recent friends
          </h2>
          <ul className="flex flex-wrap gap-2">
            {suggestions.map((friend, i) => (
              <li key={friend.id}>
                <button
                  type="button"
                  onClick={() => void addPersonToBill(db, billId, friend.name)}
                  className="inline-flex min-h-11 items-center gap-2 rounded-full bg-surface py-1 pr-4 pl-1.5 text-subhead font-medium transition-opacity active:opacity-60"
                >
                  <Avatar name={friend.name} index={loaded.people.length + i} size="sm" />
                  <span>
                    <span className="sr-only">Add </span>
                    {friend.name}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <p className="mt-6 px-4 text-footnote text-label-2">
        Friends don’t need NoDues. They’ll pay your UPI ID by scanning a QR code or from a WhatsApp
        message.
      </p>
    </Screen>
  );
}
