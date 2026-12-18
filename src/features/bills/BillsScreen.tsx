import { Link } from 'react-router';
import { Camera, Keyboard, Receipt } from 'lucide-react';
import { Screen } from '../../ui/Screen.tsx';
import { EmptyState } from '../../ui/EmptyState.tsx';
import { buttonClass } from '../../ui/button.ts';

export function BillsScreen() {
  return (
    <Screen title="Bills">
      <EmptyState
        icon={Receipt}
        title="No bills yet"
        actions={
          <>
            <Link to="/new/scan" className={buttonClass('primary')}>
              <Camera aria-hidden size={20} />
              Scan a bill
            </Link>
            <Link to="/new/manual" className={buttonClass('secondary')}>
              <Keyboard aria-hidden size={20} />
              Type a bill
            </Link>
          </>
        }
      >
        Photograph a restaurant bill or type it in. NoDues works out everyone’s exact share, tax
        included.
      </EmptyState>
    </Screen>
  );
}
