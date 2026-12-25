/** Where and when a tap landed, and the control it landed on, if any. */
export interface Tap {
  at: number;
  x: number;
  y: number;
  control: unknown;
}

const DOUBLE_TAP_MS = 500;
const SAME_SPOT_PX = 24;

/**
 * Whether a tap is the second half of a double tap that has landed on something else, because
 * the first half moved or closed what was there. Tapping the same control quickly is fine.
 */
export function isStrayTap(last: Tap | null, tap: Tap): boolean {
  return (
    last !== null &&
    tap.control !== last.control &&
    tap.at - last.at < DOUBLE_TAP_MS &&
    Math.hypot(tap.x - last.x, tap.y - last.y) < SAME_SPOT_PX
  );
}

/**
 * Ignores the second half of a double tap when it would press a different control: the next
 * person's Remove button sliding into place, or a button under a sheet that has just closed.
 */
export function ignoreStrayTaps(root: Document): void {
  let last: Tap | null = null;
  // Only a finger or mouse makes a tap. Clicks from the keyboard, a label or a script don't.
  let pressed = false;
  root.addEventListener(
    'pointerdown',
    () => {
      pressed = true;
    },
    true,
  );
  root.addEventListener(
    'click',
    (event) => {
      if (!pressed) return;
      pressed = false;
      const control =
        event.target instanceof Element
          ? event.target.closest('button, a, input, select, textarea, label')
          : null;
      const tap: Tap = { at: event.timeStamp, x: event.clientX, y: event.clientY, control };
      if (isStrayTap(last, tap)) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      last = tap;
    },
    true,
  );
}
