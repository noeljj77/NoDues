import { Clock } from 'lucide-react';
import { Screen } from '../../ui/Screen.tsx';
import { EmptyState } from '../../ui/EmptyState.tsx';

export function HistoryScreen() {
  return (
    <Screen title="History">
      <EmptyState icon={Clock} title="Nothing settled yet">
        Bills move here once everyone has paid you back.
      </EmptyState>
    </Screen>
  );
}
