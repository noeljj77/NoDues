import { useEffect, useId, useState, type SyntheticEvent } from 'react';
import { Check, CloudOff, LoaderCircle, RefreshCw, TriangleAlert } from 'lucide-react';
import {
  sendEmailCode,
  setBackupPhotos,
  signInWithGoogle,
  signOut,
  SignInError,
  syncNow,
  useSyncState,
  verifyEmailCode,
  type SyncState,
} from '../../sync/controller.ts';
import { Screen } from '../../ui/Screen.tsx';
import { GroupedList, Row } from '../../ui/GroupedList.tsx';
import { Sheet } from '../../ui/Sheet.tsx';
import { buttonClass } from '../../ui/button.ts';

const field =
  'min-h-11 min-w-0 flex-1 bg-transparent text-right text-body placeholder:text-label-3 focus-visible:outline-none aria-invalid:text-danger';

const message = (error: unknown) =>
  error instanceof SignInError ? error.message : 'Something went wrong. Try again in a moment.';

/** "just now", "5 min ago", "yesterday". */
function ago(iso: string, now: number): string {
  const seconds = Math.round((Date.parse(iso) - now) / 1000);
  if (seconds > -45) return 'just now';
  const rtf = new Intl.RelativeTimeFormat('en-IN', { numeric: 'auto', style: 'short' });
  const minutes = Math.round(seconds / 60);
  if (minutes > -60) return rtf.format(minutes, 'minute');
  const hours = Math.round(minutes / 60);
  if (hours > -24) return rtf.format(hours, 'hour');
  return rtf.format(Math.round(hours / 24), 'day');
}

const changes = (n: number) => (n === 1 ? '1 change' : `${n} changes`);

/** What sync is doing, in a few words, with an icon that isn't the only signal. */
function status(s: SyncState, now: number): { icon: typeof Check; text: string; tone: string } {
  switch (s.phase) {
    case 'syncing':
      return { icon: LoaderCircle, text: 'Syncing…', tone: 'text-label-2' };
    case 'offline':
      return {
        icon: CloudOff,
        text: s.pending > 0 ? `${changes(s.pending)} waiting for a connection` : 'Offline',
        tone: 'text-label-2',
      };
    case 'needs-sign-in':
      return { icon: TriangleAlert, text: 'Sign in again to sync', tone: 'text-warning' };
    case 'error':
      return { icon: TriangleAlert, text: 'Sync stopped', tone: 'text-danger' };
    case 'idle':
      if (s.refused > 0) {
        return {
          icon: TriangleAlert,
          text: `${changes(s.refused)} couldn’t sync`,
          tone: 'text-warning',
        };
      }
      if (s.pending > 0) {
        return { icon: RefreshCw, text: `${changes(s.pending)} to sync`, tone: 'text-label-2' };
      }
      return {
        icon: Check,
        text: s.lastSyncedAt ? `Up to date, ${ago(s.lastSyncedAt, now)}` : 'Up to date',
        tone: 'text-label-2',
      };
  }
}

/** A clock that ticks every 30 seconds, for "5 min ago". */
function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => {
      setNow(Date.now());
    }, 30_000);
    return () => {
      clearInterval(t);
    };
  }, []);
  return now;
}

function GoogleMark() {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className="size-5">
      <path
        fill="#4285F4"
        d="M23.5 12.27c0-.85-.08-1.67-.22-2.45H12v4.64h6.46a5.52 5.52 0 0 1-2.4 3.62v3h3.88c2.27-2.09 3.56-5.17 3.56-8.81z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.96-1.07 7.94-2.92l-3.88-3c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.71-4.95H1.28v3.1A12 12 0 0 0 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.29 14.28A7.2 7.2 0 0 1 4.91 12c0-.79.14-1.56.38-2.28v-3.1H1.28A12 12 0 0 0 0 12c0 1.94.46 3.77 1.28 5.38l4.01-3.1z"
      />
      <path
        fill="#EA4335"
        d="M12 4.77c1.76 0 3.34.61 4.59 1.8l3.44-3.44A11.5 11.5 0 0 0 12 0 12 12 0 0 0 1.28 6.62l4.01 3.1C6.23 6.88 8.88 4.77 12 4.77z"
      />
    </svg>
  );
}

/**
 * Google, or a 6-digit code sent by email. A code works in a Home Screen app, a link doesn't.
 * `notice` is a problem from sync itself, such as signing in to the wrong account.
 */
function SignIn({ email: knownEmail, notice }: { email?: string | null; notice?: string | null }) {
  const id = useId();
  const [email, setEmail] = useState(knownEmail ?? '');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resent, setResent] = useState(false);

  const cleanEmail = email.trim();
  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail);

  async function run(step: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await step();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }

  function send(event?: SyntheticEvent) {
    event?.preventDefault();
    if (!emailOk) {
      setError('Enter your email address, like name@gmail.com.');
      return;
    }
    void run(async () => {
      await sendEmailCode(cleanEmail);
      setResent(sentTo !== null);
      setSentTo(cleanEmail);
      setCode('');
    });
  }

  function verify(event: SyntheticEvent) {
    event.preventDefault();
    if (!sentTo) return;
    if (!/^\d{6}$/.test(code)) {
      setError('Enter the 6 digits from the email.');
      return;
    }
    void run(() => verifyEmailCode(sentTo, code));
  }

  const shownError = error ?? notice ?? null;
  const errorLine = shownError && (
    <p id={`${id}-error`} role="alert" className="px-4 pt-1.5 text-footnote text-danger">
      {shownError}
    </p>
  );

  if (sentTo) {
    return (
      <form onSubmit={verify} noValidate className="mt-6">
        <p className="px-4 pb-2 text-subhead text-label-2">
          We sent a 6-digit code to <span className="text-label">{sentTo}</span>. It works for an
          hour.
        </p>
        <ul className="overflow-hidden rounded-card bg-surface">
          <li className="flex min-h-11 items-center gap-3 px-4">
            <label htmlFor={`${id}-code`} className="w-20 shrink-0 text-body">
              Code
            </label>
            <input
              id={`${id}-code`}
              value={code}
              onChange={(e) => {
                setCode(e.target.value.replace(/\D/g, '').slice(0, 6));
                setError(null);
              }}
              placeholder="123456"
              inputMode="numeric"
              autoComplete="one-time-code"
              enterKeyHint="go"
              autoFocus
              aria-invalid={shownError !== null}
              aria-describedby={shownError ? `${id}-error` : undefined}
              className={`${field} tracking-[0.2em] tabular-nums`}
            />
          </li>
        </ul>
        {errorLine}
        <button type="submit" disabled={busy} className={buttonClass('primary', 'mt-4 w-full')}>
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
        <div className="mt-2 flex justify-between">
          <button
            type="button"
            className={buttonClass('plain')}
            onClick={() => {
              setSentTo(null);
              setError(null);
            }}
          >
            Use another email
          </button>
          <button
            type="button"
            disabled={busy}
            className={buttonClass('plain')}
            onClick={() => {
              send();
            }}
          >
            Send a new code
          </button>
        </div>
        <p role="status" className="px-4 text-footnote text-label-2">
          {resent && !busy ? `New code sent to ${sentTo}.` : ''}
        </p>
      </form>
    );
  }

  return (
    <div className="mt-6">
      <button
        type="button"
        disabled={busy}
        onClick={() => void run(signInWithGoogle)}
        className={buttonClass('secondary', 'w-full text-label')}
      >
        <GoogleMark />
        Continue with Google
      </button>
      <p
        aria-hidden
        className="my-4 flex items-center gap-3 text-footnote text-label-2 before:h-px before:flex-1 before:bg-separator after:h-px after:flex-1 after:bg-separator"
      >
        or
      </p>
      <form onSubmit={send} noValidate>
        <ul className="overflow-hidden rounded-card bg-surface">
          <li className="flex min-h-11 items-center gap-3 px-4">
            <label htmlFor={`${id}-email`} className="w-20 shrink-0 text-body">
              Email
            </label>
            <input
              id={`${id}-email`}
              type="email"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                setError(null);
              }}
              placeholder="name@gmail.com"
              autoComplete="email"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="send"
              aria-invalid={shownError !== null}
              aria-describedby={shownError ? `${id}-error` : undefined}
              className={field}
            />
          </li>
        </ul>
        {errorLine}
        <button type="submit" disabled={busy} className={buttonClass('primary', 'mt-4 w-full')}>
          {busy ? 'Sending…' : 'Email me a sign-in code'}
        </button>
      </form>
    </div>
  );
}

/** An iOS switch. The whole row is the control, so it's easy to hit. */
function SwitchRow({
  label,
  checked,
  disabled,
  onChange,
  describedBy,
}: {
  label: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (on: boolean) => void;
  describedBy?: string;
}) {
  return (
    <li>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-describedby={describedBy}
        disabled={disabled}
        onClick={() => {
          onChange(!checked);
        }}
        className="group flex min-h-11 w-full items-center justify-between gap-4 px-4 py-2 text-left text-body disabled:opacity-50"
      >
        <span>{label}</span>
        <span
          aria-hidden
          className="relative h-[31px] w-[51px] shrink-0 rounded-full bg-fill-strong transition-colors duration-200 ease-ios group-aria-checked:bg-accent"
        >
          <span className="absolute top-0.5 left-0.5 size-[27px] rounded-full bg-white shadow-[0_3px_8px_rgb(0_0_0/0.15),0_1px_1px_rgb(0_0_0/0.16)] transition-transform duration-200 ease-ios group-aria-checked:translate-x-5" />
        </span>
      </button>
    </li>
  );
}

function SignedIn({ s }: { s: SyncState }) {
  const id = useId();
  const now = useNow();
  const [confirming, setConfirming] = useState(false);
  const [unsent, setUnsent] = useState(0);
  const [busy, setBusy] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const st = status(s, now);
  const Icon = st.icon;

  async function leave(force: boolean) {
    setBusy(true);
    try {
      const left = await signOut({ force });
      if (left > 0) setUnsent(left);
      else setConfirming(false);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <GroupedList header="Signed in">
        <Row label="Email" value={<span className="break-all">{s.account?.email ?? '—'}</span>} />
      </GroupedList>

      <GroupedList
        header="Sync"
        footer={
          s.phase === 'error' && s.error
            ? s.error
            : s.refused > 0
              ? 'Your account didn’t accept some changes. They stay on this iPhone and NoDues tries them again.'
              : 'Bills and friends sync with your other devices whenever you’re online.'
        }
      >
        <li className="flex min-h-11 items-center justify-between gap-4 px-4 py-2.5 text-body">
          <span>Status</span>
          <span role="status" className={`flex items-center gap-1.5 text-right ${st.tone}`}>
            <Icon
              aria-hidden
              size={16}
              className={s.phase === 'syncing' ? 'animate-spin motion-reduce:animate-none' : ''}
            />
            {st.text}
          </span>
        </li>
        <li>
          <button
            type="button"
            disabled={s.phase === 'syncing'}
            onClick={() => void syncNow()}
            className="flex min-h-11 w-full items-center px-4 text-left text-body text-accent active:bg-fill disabled:opacity-40"
          >
            Sync now
          </button>
        </li>
      </GroupedList>

      {s.phase === 'needs-sign-in' && <SignIn email={s.account?.email} notice={s.signInNotice} />}

      <GroupedList
        header="Photos"
        footer={
          <>
            <p id={`${id}-photos`}>
              Off unless you turn it on. Bill photos are then kept privately in your account, so
              your other devices can show them. Turning it off removes them from your account.
            </p>
            {photoError && (
              <p role="alert" className="mt-1 text-danger">
                {photoError}
              </p>
            )}
          </>
        }
      >
        <SwitchRow
          label="Back up bill photos"
          checked={s.backupPhotos}
          describedBy={`${id}-photos`}
          disabled={busy}
          onChange={(on) => {
            setPhotoError(null);
            setBusy(true);
            setBackupPhotos(on)
              .catch((e: unknown) => {
                setPhotoError(message(e));
              })
              .finally(() => {
                setBusy(false);
              });
          }}
        />
      </GroupedList>

      <button
        type="button"
        onClick={() => {
          setUnsent(0);
          setConfirming(true);
        }}
        className={buttonClass('secondary', 'mt-8 w-full text-danger')}
      >
        Sign out
      </button>

      <Sheet
        open={confirming}
        onClose={() => {
          setConfirming(false);
        }}
        title="Sign out of NoDues?"
        subtitle={s.account?.email ?? undefined}
      >
        <div className="space-y-3 text-subhead text-label-2">
          <p>
            Your bills and friends stay in your account. Signing out removes them from this iPhone
            until you sign in again.
          </p>
          {!s.backupPhotos && (
            <p>Bill photos aren’t backed up, so the ones on this iPhone are deleted for good.</p>
          )}
          {unsent > 0 && (
            <p role="alert" className="text-danger">
              {changes(unsent)} haven’t reached your account. Connect to the internet and try again,
              or sign out anyway and lose them.
            </p>
          )}
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={() => void leave(unsent > 0)}
          className={buttonClass('primary', 'mt-5 w-full bg-danger')}
        >
          {busy
            ? 'Signing out…'
            : unsent > 0
              ? 'Sign out and lose changes'
              : 'Sign out and remove from iPhone'}
        </button>
      </Sheet>
    </>
  );
}

/** Sign in to sync bills and friends across devices; optional, in Settings. */
export function AccountScreen() {
  const s = useSyncState();
  return (
    <Screen title="Account" back={{ to: '/settings', label: 'Settings' }}>
      {!s.available ? (
        <GroupedList footer="This copy of NoDues isn’t connected to an account server, so everything stays on this iPhone.">
          <Row label="Sync" value="Not available" />
        </GroupedList>
      ) : s.account ? (
        <SignedIn s={s} />
      ) : (
        <>
          <p className="-mt-1 px-4 text-subhead text-pretty text-label-2">
            Sign in to keep your bills and friends on all your devices. NoDues works fully without
            an account, and the bills already on this iPhone join your account when you sign in.
          </p>
          <SignIn />
          <p className="mt-6 px-4 text-footnote text-label-2">
            Bill photos stay on this iPhone unless you turn on photo backup after signing in. NoDues
            never sees your bank details or UPI PIN.
          </p>
        </>
      )}
    </Screen>
  );
}
