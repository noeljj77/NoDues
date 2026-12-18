import { Users } from 'lucide-react';
import { Screen } from '../../ui/Screen.tsx';
import { EmptyState } from '../../ui/EmptyState.tsx';

export function FriendsScreen() {
  return (
    <Screen title="Friends">
      <EmptyState icon={Users} title="No saved friends">
        People you split bills with are saved here, so next time you can add them with one tap.
      </EmptyState>
    </Screen>
  );
}
