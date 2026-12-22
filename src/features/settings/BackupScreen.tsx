import { useRef, useState, type ChangeEvent } from 'react';
import { Check, FileUp, Share } from 'lucide-react';
import {
  createBackup,
  markBackedUp,
  openBackup,
  restoreBackup,
  type Backup,
  type OpenedBackup,
  type RestoreResult,
} from '../../backup/backup.ts';
import { BackupError } from '../../backup/format.ts';
import { db, requestPersistentStorage } from '../../db/index.ts';
import { formatDayMonthYear } from '../../lib/dates.ts';
import { buttonClass } from '../../ui/button.ts';
import { GroupedList, Row } from '../../ui/GroupedList.tsx';
import { Screen } from '../../ui/Screen.tsx';

const bills = (n: number) => (n === 1 ? '1 bill' : `${String(n)} bills`);

function fileSize(bytes: number): string {
  if (bytes < 1_000_000) return `${String(Math.max(1, Math.round(bytes / 1000)))} KB`;
  return `${(bytes / 1_000_000).toFixed(1)} MB`;
}

const isFull = (error: unknown) =>
  error instanceof Error &&
  (error.name === 'QuotaExceededError' ||
    (error.name === 'AbortError' && /quota/i.test(error.message)));

function problem(error: unknown, fallback: string): string {
  if (error instanceof BackupError) return error.message;
  if (isFull(error)) return 'This phone is out of space. Free some up, then try again.';
  return fallback;
}

function Problem({ children }: { children: string }) {
  return (
    <p role="alert" className="px-4 pt-2 text-footnote text-danger">
      {children}
    </p>
  );
}

const canShare = (file: File) =>
  typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] });

function download(file: File) {
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = file.name;
  link.click();
  // Safari reads the file after the click returns.
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 60_000);
}

/**
 * Two taps: make the file, then save it. iPhones only open the share sheet straight after a tap,
 * and gathering the photos can take longer than that allows.
 */
function MakeBackup() {
  const [backup, setBackup] = useState<Backup | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function make() {
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      setBackup(await createBackup(db));
    } catch (e) {
      setError(problem(e, 'The backup couldn’t be made. Your bills are safe; try again.'));
    } finally {
      setBusy(false);
    }
  }

  async function save({ file, createdAt }: Backup) {
    setError(null);
    try {
      if (canShare(file)) await navigator.share({ files: [file] });
      else download(file);
      await markBackedUp(db, createdAt);
      setSaved(true);
      setBackup(null);
    } catch (e) {
      // Closing the share sheet isn't a failure: the file is still ready to save.
      if (e instanceof DOMException && e.name === 'AbortError') return;
      setError('The file couldn’t be saved. Try again.');
    }
  }

  return (
    <section aria-labelledby="make-backup">
      <h2 id="make-backup" className="text-title-3 font-semibold">
        Back up
      </h2>
      <p className="mt-1 text-subhead text-pretty text-label-2">
        Puts your bills, friends, payment details and photos in one file. Keep it off this phone,
        such as in iCloud Drive. It includes names and UPI IDs, so store it somewhere private.
      </p>
      {backup ? (
        <>
          <p className="mt-4 text-subhead tabular-nums">
            Ready: {bills(backup.billCount)}, {fileSize(backup.file.size)}
          </p>
          <button
            type="button"
            onClick={() => void save(backup)}
            className={buttonClass('primary', 'mt-2 w-full')}
          >
            <Share aria-hidden size={20} />
            Save backup file
          </button>
        </>
      ) : (
        <button
          type="button"
          disabled={busy}
          onClick={() => void make()}
          className={buttonClass('primary', 'mt-4 w-full')}
        >
          {busy ? 'Making backup…' : 'Make a backup'}
        </button>
      )}
      <p role="status" className="flex items-center gap-1.5 px-4 text-footnote text-label-2">
        {saved && (
          <>
            <Check aria-hidden size={16} className="mt-2 shrink-0" />
            <span className="pt-2">Backup made. Check that the file is where you saved it.</span>
          </>
        )}
      </p>
      {error && <Problem>{error}</Problem>}
    </section>
  );
}

function resultText({ added, alreadyHere, photosMissing }: RestoreResult): string {
  const parts = [`${bills(added)} added.`];
  if (alreadyHere > 0) parts.push(`${bills(alreadyHere)} already here, left as they were.`);
  if (photosMissing > 0) {
    parts.push(
      photosMissing === 1
        ? '1 photo was damaged in the file and couldn’t be added.'
        : `${String(photosMissing)} photos were damaged in the file and couldn’t be added.`,
    );
  }
  return parts.join(' ');
}

function RestoreBackup() {
  const input = useRef<HTMLInputElement>(null);
  const [opened, setOpened] = useState<OpenedBackup | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function choose(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    // Cleared so choosing the same file again still counts as a change.
    const field = event.target;
    if (!file) return;
    setError(null);
    setResult(null);
    setOpened(null);
    setProgress('Checking the file…');
    try {
      setOpened(await openBackup(db, file));
    } catch (e) {
      setError(problem(e, 'The file couldn’t be opened. Try choosing it again.'));
    } finally {
      setProgress(null);
      field.value = '';
    }
  }

  async function restore(backup: OpenedBackup) {
    setError(null);
    setProgress('Adding bills…');
    try {
      const done = await restoreBackup(db, backup, (n, total) => {
        setProgress(`Adding bills… ${String(n + 1)} of ${String(total)}`);
      });
      setResult(done.added === 0 ? 'Friends and payment details added.' : resultText(done));
      setOpened(null);
      void requestPersistentStorage();
    } catch (e) {
      setError(
        problem(e, 'Not every bill could be added. Try again; bills already added are kept.'),
      );
    } finally {
      setProgress(null);
    }
  }

  return (
    <section aria-labelledby="restore-backup" className="mt-10">
      <h2 id="restore-backup" className="text-title-3 font-semibold">
        Restore
      </h2>
      <p className="mt-1 text-subhead text-pretty text-label-2">
        Adds the bills in a backup file that aren’t on this phone. Bills already here stay as they
        are.
      </p>
      <input
        ref={input}
        type="file"
        accept=".zip,application/zip"
        aria-label="Backup file"
        className="sr-only"
        tabIndex={-1}
        onChange={(e) => void choose(e)}
      />
      {opened && (
        <div className="mt-4">
          <GroupedList>
            <Row label="Backed up" value={formatDayMonthYear(new Date(opened.data.createdAt))} />
            <Row label="In the file" value={bills(opened.data.bills.length)} />
            <Row label="Not on this phone" value={bills(opened.newBills)} />
          </GroupedList>
          <button
            type="button"
            disabled={progress !== null}
            onClick={() => void restore(opened)}
            className={buttonClass('primary', 'mt-4 w-full')}
          >
            {progress ??
              (opened.newBills > 0
                ? `Add ${bills(opened.newBills)}`
                : 'Add friends and payment details')}
          </button>
        </div>
      )}
      <button
        type="button"
        disabled={progress !== null}
        onClick={() => input.current?.click()}
        className={buttonClass('secondary', `w-full ${opened ? 'mt-2' : 'mt-4'}`)}
      >
        <FileUp aria-hidden size={20} />
        {opened ? 'Choose another file' : (progress ?? 'Choose a backup file')}
      </button>
      <p role="status" className="px-4 pt-2 text-footnote text-label-2">
        {result}
      </p>
      {error && <Problem>{error}</Problem>}
    </section>
  );
}

export function BackupScreen() {
  return (
    <Screen title="Backup" back={{ to: '/settings', label: 'Settings' }}>
      <MakeBackup />
      <RestoreBackup />
    </Screen>
  );
}
