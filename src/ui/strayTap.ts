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

let last: Tap | null = null;
let shifted = false;

/**
 * Call when the control just tapped goes away and something else takes its place, such as the
 * next person's Remove button or whatever is under a closing sheet. The second half of a double
 * tap is then ignored. Everywhere else quick taps count, so moving on fast through the screens
 * still works.
 */
export function ignoreDoubleTap(): void {
  shifted = true;
}

/** Starts watching taps, for `ignoreDoubleTap`. */
export function watchTaps(root: Document): void {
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
      if (shifted && isStrayTap(last, tap)) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      last = tap;
      shifted = false;
    },
    true,
  );
}
