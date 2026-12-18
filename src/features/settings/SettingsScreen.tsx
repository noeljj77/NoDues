import { Screen } from '../../ui/Screen.tsx';
import { GroupedList, Row } from '../../ui/GroupedList.tsx';

export function SettingsScreen() {
  return (
    <Screen title="Settings">
      <GroupedList
        header="Your payment details"
        footer="Friends pay this UPI ID. You’ll be able to add it when bill splitting arrives."
      >
        <Row label="UPI ID" value="Not set" />
      </GroupedList>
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
