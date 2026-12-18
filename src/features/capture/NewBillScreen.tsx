import { Link } from 'react-router';
import { Camera, Keyboard } from 'lucide-react';
import { Screen } from '../../ui/Screen.tsx';
import { EmptyState } from '../../ui/EmptyState.tsx';
import { buttonClass } from '../../ui/button.ts';

export function NewBillScreen() {
  return (
    <Screen title="Scan a bill" back={{ to: '/', label: 'Bills' }}>
      <EmptyState
        icon={Camera}
        title="Scanning is on its way"
        actions={
          <Link to="/new/manual" replace className={buttonClass('secondary')}>
            <Keyboard aria-hidden size={20} />
            Type a bill
          </Link>
        }
      >
        Soon you’ll photograph the bill here and NoDues will read it on your phone. For now, type it
        in.
      </EmptyState>
    </Screen>
  );
}
