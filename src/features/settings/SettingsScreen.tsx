import { useLiveQuery } from 'dexie-react-hooks';
import { Link } from 'react-router';
import { ChevronRight } from 'lucide-react';
import { useSyncState } from '../../sync/controller.ts';
import { lastBackupAt } from '../../backup/backup.ts';
import { formatDayMonthYear } from '../../lib/dates.ts';
import { db } from '../../db/index.ts';
import { Screen } from '../../ui/Screen.tsx';
import { GroupedList, Row } from '../../ui/GroupedList.tsx';
import { PayerDetailsForm } from './PayerDetailsForm.tsx';

export function SettingsScreen() {
  const sync = useSyncState();
  // Read-only here: the owner's record is created the first time details are saved.
  const self = useLiveQuery(
    async () => (await db.people.filter((p) => p.isSelf).first()) ?? null,
    [],
  );
  const lastBackup = useLiveQuery(() => lastBackupAt(db), []);
  // Nothing shows until the details have loaded, so rows don't jump down under a tap.
  if (self === undefined || lastBackup === undefined)
    return <Screen title="Settings">{null}</Screen>;

  return (
    <Screen title="Settings">
      <section className="mt-2" aria-labelledby="payment-details">
        <h2 id="payment-details" className="px-4 pb-1.5 text-footnote text-label-2 uppercase">
          Your payment details
        </h2>
        <PayerDetailsForm self={self ?? { name: '', upiId: null }} submitLabel="Save details" />
      </section>
      {sync.available && (
        <GroupedList header="Account">
          <li>
            <Link
              to="/settings/account"
              className="flex min-h-11 items-center justify-between gap-3 py-2 pr-3 pl-4 text-body active:bg-fill"
            >
              <span>Sync across devices</span>
              <span className="flex min-w-0 items-center gap-1 text-label-2">
                <span className="truncate">
                  {sync.account ? (sync.account.email ?? 'On') : 'Off'}
                </span>
                <ChevronRight aria-hidden size={18} className="shrink-0 text-label-3" />
              </span>
            </Link>
          </li>
        </GroupedList>
      )}
      <GroupedList
        header="Backup"
        footer={
          sync.account
            ? undefined
            : 'Your bills are only on this phone. A backup file brings them back if it’s lost or replaced.'
        }
      >
        <li>
          <Link
            to="/settings/backup"
            className="flex min-h-11 items-center justify-between gap-3 py-2 pr-3 pl-4 text-body active:bg-fill"
          >
            <span>Back up and restore</span>
            <span className="flex items-center gap-1 text-label-2">
              {lastBackup === null ? 'Never' : formatDayMonthYear(new Date(lastBackup))}
              <ChevronRight aria-hidden size={18} className="shrink-0 text-label-3" />
            </span>
          </Link>
        </li>
      </GroupedList>
      <GroupedList
        header="Privacy"
        footer={`Bill photos are read on this phone and ${sync.account && sync.backupPhotos ? 'backed up privately to your account' : 'never uploaded'}. NoDues never moves money, never sees your bank details and never asks for your UPI PIN.`}
      >
        <Row
          label="Data stored"
          value={sync.account ? 'This phone and your account' : 'On this phone'}
        />
      </GroupedList>
      <GroupedList header="About">
        <Row label="Version" value={__APP_VERSION__} />
      </GroupedList>
    </Screen>
  );
}
