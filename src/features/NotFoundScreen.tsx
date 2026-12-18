import { Link } from 'react-router';
import { SearchX } from 'lucide-react';
import { Screen } from '../ui/Screen.tsx';
import { EmptyState } from '../ui/EmptyState.tsx';
import { buttonClass } from '../ui/button.ts';

export function NotFoundScreen() {
  return (
    <Screen title="Not found">
      <EmptyState
        icon={SearchX}
        title="This page doesn’t exist"
        actions={
          <Link to="/" className={buttonClass('secondary')}>
            Go to Bills
          </Link>
        }
      >
        The link may be old. Your bills are safe on this phone.
      </EmptyState>
    </Screen>
  );
}
