import { Camera, Keyboard } from 'lucide-react';
import { Screen } from '../../ui/Screen.tsx';
import { EmptyState } from '../../ui/EmptyState.tsx';

interface NewBillScreenProps {
  mode: 'scan' | 'manual';
}

export function NewBillScreen({ mode }: NewBillScreenProps) {
  const scan = mode === 'scan';
  return (
    <Screen title={scan ? 'Scan a bill' : 'Type a bill'} back={{ to: '/', label: 'Bills' }}>
      <EmptyState
        icon={scan ? Camera : Keyboard}
        title={scan ? 'Scanning is on its way' : 'Typing a bill is on its way'}
      >
        {scan
          ? 'Soon you’ll photograph the bill here and NoDues will read it on your phone.'
          : 'Soon you’ll type each item here, then tap who had what.'}
      </EmptyState>
    </Screen>
  );
}
