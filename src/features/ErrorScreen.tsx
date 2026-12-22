import { useEffect } from 'react';
import { useRouteError } from 'react-router';
import { RefreshCw, TriangleAlert } from 'lucide-react';
import { Screen } from '../ui/Screen.tsx';
import { EmptyState } from '../ui/EmptyState.tsx';
import { buttonClass } from '../ui/button.ts';

/** Shown when a screen fails to load or crashes, such as when an update replaced its files. */
export function ErrorScreen() {
  const error = useRouteError();
  useEffect(() => {
    console.error('A screen failed:', error);
  }, [error]);
  return (
    <Screen title="Something went wrong">
      <EmptyState
        icon={TriangleAlert}
        title="This screen didn’t open"
        actions={
          <>
            <button
              type="button"
              className={buttonClass('primary')}
              onClick={() => {
                window.location.reload();
              }}
            >
              <RefreshCw aria-hidden size={20} />
              Reload NoDues
            </button>
            <a href="/" className={buttonClass('plain')}>
              Go to Bills
            </a>
          </>
        }
      >
        Your bills are safe on this phone. Reloading usually fixes this.
      </EmptyState>
    </Screen>
  );
}
