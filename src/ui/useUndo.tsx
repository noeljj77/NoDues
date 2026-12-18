import { useCallback, useState } from 'react';
import { FloatingToast, Toast } from './Toast.tsx';

interface Offer {
  message: string;
  undo: () => Promise<unknown>;
}

/**
 * An "Undo" toast for the last change. `offerUndo` shows it; `toast` is the element to render,
 * in the screen's footer, or floating above the tab bar on tab screens.
 */
export function useUndo({ floating = false } = {}) {
  const [offer, setOffer] = useState<Offer | null>(null);
  const dismiss = useCallback(() => {
    setOffer(null);
  }, []);
  const offerUndo = useCallback((message: string, undo: () => Promise<unknown>) => {
    setOffer({ message, undo });
  }, []);
  const Shown = floating ? FloatingToast : Toast;
  const toast = offer && (
    <Shown
      message={offer.message}
      actionLabel="Undo"
      onAction={() => {
        void offer.undo();
        setOffer(null);
      }}
      onDismiss={dismiss}
    />
  );
  return { offerUndo, toast };
}
