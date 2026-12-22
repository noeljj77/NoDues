import { Link } from 'react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { billsToRemindAbout, snoozeReminder } from '../../backup/backup.ts';
import { db } from '../../db/index.ts';
import { useSyncState } from '../../sync/controller.ts';
import { buttonClass } from '../../ui/button.ts';

/** Shown after two weeks without a backup, unless bills are already kept in an account. */
export function BackupReminder() {
  const { account } = useSyncState();
  const count = useLiveQuery(() => billsToRemindAbout(db), []) ?? 0;
  if (account || count === 0) return null;
  return (
    <section
      aria-labelledby="backup-reminder"
      className="mt-6 rounded-card bg-surface px-4 pt-3 pb-1"
    >
      <h2 id="backup-reminder" className="text-body font-semibold">
        {count === 1 ? '1 bill isn’t backed up' : `${String(count)} bills aren’t backed up`}
      </h2>
      <p className="mt-0.5 text-subhead text-pretty text-label-2">
        Save a backup file in case this phone is lost or replaced.
      </p>
      <div className="-mx-5 mt-1 flex justify-between">
        <Link to="/settings/backup" className={buttonClass('plain')}>
          Back up bills
        </Link>
        <button
          type="button"
          onClick={() => void snoozeReminder(db)}
          className={buttonClass('plain', 'font-normal')}
        >
          Not now
        </button>
      </div>
    </section>
  );
}
