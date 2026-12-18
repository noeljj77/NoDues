import { useEffect } from 'react';

interface ToastProps {
  message: string;
  /** e.g. "Undo". */
  actionLabel: string;
  onAction: () => void;
  /** Called when the toast times out. */
  onDismiss: () => void;
  /** How long it stays, in milliseconds. */
  duration?: number;
}

/**
 * A short message with one action, such as undoing a delete. It sits in the screen's footer so
 * it never covers the content, and goes away by itself.
 */
export function Toast({ message, actionLabel, onAction, onDismiss, duration = 6000 }: ToastProps) {
  useEffect(() => {
    const timer = setTimeout(onDismiss, duration);
    return () => {
      clearTimeout(timer);
    };
  }, [message, onDismiss, duration]);

  return (
    <div
      role="status"
      className="toast mb-3 flex min-h-11 items-center gap-3 rounded-xl bg-label py-1 pr-1 pl-4 text-bg"
    >
      <span className="min-w-0 flex-1 truncate text-subhead">{message}</span>
      <button
        type="button"
        onClick={onAction}
        className="min-h-11 shrink-0 rounded-lg px-3 text-subhead font-semibold text-accent-inverse active:opacity-60"
      >
        {actionLabel}
      </button>
    </div>
  );
}

/** A toast for tab screens, floating just above the tab bar. */
export function FloatingToast(props: ToastProps) {
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(env(safe-area-inset-bottom)+3.75rem)] z-40">
      <div className="px-safe pointer-events-auto mx-auto max-w-xl">
        <Toast {...props} />
      </div>
    </div>
  );
}
