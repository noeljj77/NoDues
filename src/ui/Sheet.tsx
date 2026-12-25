import { useEffect, useId, useRef, type ReactNode } from 'react';
import { ignoreDoubleTap } from './strayTap.ts';

interface SheetProps {
  open: boolean;
  onClose: () => void;
  /** What Done and tapping outside do, for a sheet with something to save first. Escape cancels. */
  onDone?: () => void;
  title: string;
  /** A line under the title, e.g. the item's amount. */
  subtitle?: ReactNode;
  children: ReactNode;
}

/**
 * An iOS bottom sheet built on <dialog>, so focus is held inside it and Escape,
 * the grabber-less "Done" button or tapping the dimmed backdrop closes it.
 */
export function Sheet({ open, onClose, onDone = onClose, title, subtitle, children }: SheetProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  // Only a press that starts and ends on the backdrop closes the sheet, so the
  // finger lifting after a long-press that opened it doesn't close it again.
  const pressedBackdrop = useRef(false);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) {
      ignoreDoubleTap();
      dialog.close();
    }
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={onClose}
      onPointerDown={(e) => {
        // A press on the dialog element itself is a press on the backdrop.
        pressedBackdrop.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (pressedBackdrop.current && e.target === e.currentTarget) onDone();
        pressedBackdrop.current = false;
      }}
      className="sheet pb-safe fixed inset-x-0 top-auto bottom-0 m-0 mx-auto max-h-[85dvh] w-full max-w-xl overflow-y-auto rounded-t-sheet bg-bg p-0 text-label backdrop:bg-black/40"
    >
      <div className="px-safe pt-2 pb-4">
        <div aria-hidden className="mx-auto mb-3 h-1.5 w-9 rounded-full bg-fill-strong" />
        <header className="mb-3 flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="text-title-3 font-semibold text-balance">
              {title}
            </h2>
            {subtitle && <p className="mt-0.5 text-subhead text-label-2">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onDone}
            className="-mt-1 min-h-11 shrink-0 px-2 text-body font-semibold text-accent active:opacity-60"
          >
            Done
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}
