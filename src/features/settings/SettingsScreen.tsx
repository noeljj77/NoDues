import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../db/index.ts';
import { Screen } from '../../ui/Screen.tsx';
import { GroupedList, Row } from '../../ui/GroupedList.tsx';
import { PayerDetailsForm } from './PayerDetailsForm.tsx';

export function SettingsScreen() {
  // Read-only here: the owner's record is created the first time details are saved.
  const self = useLiveQuery(
    async () => (await db.people.filter((p) => p.isSelf).first()) ?? null,
    [],
  );

  return (
    <Screen title="Settings">
      <section className="mt-2" aria-labelledby="payment-details">
        <h2 id="payment-details" className="px-4 pb-1.5 text-footnote text-label-2 uppercase">
          Your payment details
        </h2>
        {self !== undefined && (
          <PayerDetailsForm
            key={self?.id ?? 'new'}
            self={self ?? { name: '', upiId: null }}
            submitLabel="Save details"
          />
        )}
      </section>
      <GroupedList
        header="Privacy"
        footer="Bill photos are read on this phone and never uploaded. NoDues never moves money, never sees your bank details and never asks for your UPI PIN."
      >
        <Row label="Data stored" value="On this phone" />
      </GroupedList>
      <GroupedList header="About">
        <Row label="Version" value={__APP_VERSION__} />
      </GroupedList>
    </Screen>
  );
}
