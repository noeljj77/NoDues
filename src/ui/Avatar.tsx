import { initials } from '../lib/names.ts';

/**
 * Avatar colours, one per person in the order they were added. Each pairs a
 * background with the text colour that keeps the initials at 4.5:1 or better,
 * in light and dark mode. No violet. The payer always uses the accent.
 */
const palette: readonly { bg: string; fg: string }[] = [
  { bg: '#0a5ed7', fg: '#ffffff' }, // blue
  { bg: '#ff9f0a', fg: '#000000' }, // orange
  { bg: '#c2185b', fg: '#ffffff' }, // pink
  { bg: '#30b0c7', fg: '#000000' }, // teal
  { bg: '#d70015', fg: '#ffffff' }, // red
  { bg: '#ffd60a', fg: '#000000' }, // yellow
  { bg: '#7d5a3a', fg: '#ffffff' }, // brown
  { bg: '#00c7be', fg: '#000000' }, // mint
];

interface AvatarProps {
  name: string;
  /** Position on the bill; picks the colour. */
  index: number;
  isPayer?: boolean;
  size?: 'sm' | 'md' | 'lg';
}

const sizes = {
  sm: 'h-6 w-6 text-[0.6875rem]',
  md: 'h-9 w-9 text-subhead',
  lg: 'h-11 w-11 text-callout',
};

/** A round, coloured badge with initials. Decorative: the name is always shown or labelled beside it. */
export function Avatar({ name, index, isPayer = false, size = 'md' }: AvatarProps) {
  const colour =
    palette[((Math.max(0, index - 1) % palette.length) + palette.length) % palette.length];
  return (
    <span
      aria-hidden
      className={`inline-grid shrink-0 place-items-center rounded-full font-semibold ${sizes[size]} ${
        isPayer ? 'bg-accent text-on-accent' : ''
      }`}
      style={isPayer ? undefined : { backgroundColor: colour?.bg, color: colour?.fg }}
    >
      {initials(name) || '?'}
    </span>
  );
}
