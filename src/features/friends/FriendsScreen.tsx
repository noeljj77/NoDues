import { useId, useRef, useState, type RefObject, type SyntheticEvent } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { ChevronRight, Trash2, Users } from 'lucide-react';
import { db } from '../../db/index.ts';
import { savedFriends } from '../../db/bills.ts';
import { FriendNameTaken, forgetFriend, rememberFriend, updateFriend } from '../../db/friends.ts';
import type { PersonRecord } from '../../db/schema.ts';
import { useSyncState } from '../../sync/controller.ts';
import { upiIdProblemMessage, validateUpiId } from '../../upi/vpa.ts';
import { Avatar } from '../../ui/Avatar.tsx';
import { EmptyState } from '../../ui/EmptyState.tsx';
import { Screen } from '../../ui/Screen.tsx';
import { Sheet } from '../../ui/Sheet.tsx';
import { useUndo } from '../../ui/useUndo.tsx';
import { buttonClass } from '../../ui/button.ts';

export function FriendsScreen() {
  const friends = useLiveQuery(() => savedFriends(db), []);
  const { account } = useSyncState();
  const [editing, setEditing] = useState<PersonRecord | null>(null);
  const { offerUndo, toast } = useUndo({ floating: true });
  const form = useRef<HTMLFormElement>(null);

  if (friends === undefined) return <Screen title="Friends">{null}</Screen>;

  if (friends.length === 0) {
    return (
      <Screen title="Friends">
        <EmptyState icon={Users} title="No saved friends">
          People you split bills with are saved here, so next time you can add them with one tap.
        </EmptyState>
        {toast}
      </Screen>
    );
  }

  // Friends are listed by name here; bills offer the most recent first.
  const sorted = [...friends].sort((a, b) => a.name.localeCompare(b.name));

  return (
    <Screen title="Friends">
      <p className="-mt-1 mb-4 px-4 text-subhead text-label-2">
        Saved from your bills. Only you can see them, and they{' '}
        {account ? 'are kept on this phone and in your account.' : 'stay on this phone.'}
      </p>
      <ul
        aria-label="Saved friends"
        className="divide-y divide-separator overflow-hidden rounded-card bg-surface"
      >
        {sorted.map((friend, index) => (
          <li key={friend.id}>
            <button
              type="button"
              onClick={() => {
                setEditing(friend);
              }}
              aria-label={`Edit ${friend.name}`}
              className="flex min-h-15 w-full items-center gap-3 py-2 pr-3 pl-4 text-left active:bg-fill"
            >
              <Avatar name={friend.name} index={index} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-body">{friend.name}</span>
                <span className="block truncate text-footnote text-label-2">
                  {friend.upiId ?? 'No UPI ID'}
                </span>
              </span>
              <ChevronRight aria-hidden size={18} className="shrink-0 text-label-3" />
            </button>
          </li>
        ))}
      </ul>

      <Sheet
        open={editing !== null}
        onClose={() => {
          setEditing(null);
        }}
        onDone={() => form.current?.requestSubmit()}
        title={editing ? `Edit ${editing.name}` : ''}
      >
        {editing && (
          <FriendForm
            key={editing.id}
            formRef={form}
            friend={editing}
            onSaved={() => {
              setEditing(null);
            }}
            onRemove={() => {
              const friend = editing;
              void forgetFriend(db, friend.id);
              offerUndo(`Removed ${friend.name}`, () => rememberFriend(db, friend.id));
              setEditing(null);
            }}
          />
        )}
      </Sheet>
      {toast}
    </Screen>
  );
}

interface FriendFormProps {
  formRef: RefObject<HTMLFormElement | null>;
  friend: PersonRecord;
  onSaved: () => void;
  onRemove: () => void;
}

function FriendForm({ formRef, friend, onSaved, onRemove }: FriendFormProps) {
  const id = useId();
  const [name, setName] = useState(friend.name);
  const [upiId, setUpiId] = useState(friend.upiId ?? '');
  const [tried, setTried] = useState(false);
  const [nameTaken, setNameTaken] = useState<string | null>(null);

  const upiCheck = upiId.trim() === '' ? null : validateUpiId(upiId);
  const nameError =
    nameTaken ?? (tried && name.trim() === '' ? 'Add a name, or delete this friend.' : null);
  const upiError = tried && upiCheck && !upiCheck.ok ? upiIdProblemMessage(upiCheck.reason) : null;

  async function save(event: SyntheticEvent) {
    event.preventDefault();
    if (name === friend.name && upiId === (friend.upiId ?? '')) {
      onSaved();
      return;
    }
    setTried(true);
    if (name.trim() === '' || (upiCheck && !upiCheck.ok)) return;
    try {
      await updateFriend(db, friend.id, { name, upiId: upiCheck?.value ?? null });
      onSaved();
    } catch (error) {
      if (error instanceof FriendNameTaken) setNameTaken(error.message);
      else throw error;
    }
  }

  const field =
    'min-h-11 min-w-0 flex-1 bg-transparent text-right text-body placeholder:text-label-3 focus-visible:outline-none aria-invalid:text-danger';

  return (
    <form ref={formRef} onSubmit={(e) => void save(e)} noValidate>
      <ul className="divide-y divide-separator overflow-hidden rounded-card bg-surface">
        <li className="flex min-h-11 items-center gap-3 px-4">
          <label htmlFor={`${id}-name`} className="w-20 shrink-0 text-body">
            Name
          </label>
          <input
            id={`${id}-name`}
            value={name}
            maxLength={100}
            onChange={(e) => {
              setName(e.target.value);
              setNameTaken(null);
            }}
            autoCapitalize="words"
            autoComplete="off"
            enterKeyHint="next"
            aria-invalid={nameError !== null}
            aria-describedby={nameError ? `${id}-name-error` : undefined}
            className={field}
          />
        </li>
        <li className="flex min-h-11 items-center gap-3 px-4">
          <label htmlFor={`${id}-upi`} className="w-20 shrink-0 text-body">
            UPI ID
          </label>
          <input
            id={`${id}-upi`}
            value={upiId}
            maxLength={200}
            onChange={(e) => {
              setUpiId(e.target.value);
            }}
            placeholder="Optional"
            inputMode="email"
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="done"
            aria-invalid={upiError !== null}
            aria-describedby={upiError ? `${id}-upi-error` : `${id}-upi-help`}
            className={field}
          />
        </li>
      </ul>
      <div className="px-4 pt-1.5 text-footnote">
        {nameError && (
          <p id={`${id}-name-error`} className="text-danger">
            {nameError}
          </p>
        )}
        {upiError ? (
          <p id={`${id}-upi-error`} className="text-danger">
            {upiError}
          </p>
        ) : (
          <p id={`${id}-upi-help`} className="text-label-2">
            Only for your own records. Payments always go to your UPI ID.
          </p>
        )}
      </div>
      <button type="submit" className={buttonClass('primary', 'mt-4 w-full')}>
        Save changes
      </button>
      <button
        type="button"
        onClick={onRemove}
        className={buttonClass('secondary', 'mt-3 w-full text-danger')}
      >
        <Trash2 aria-hidden size={20} />
        Delete friend
      </button>
      <p className="mt-2 px-4 text-footnote text-label-2">
        Past bills keep their name. Adding them to a new bill saves them again.
      </p>
    </form>
  );
}
