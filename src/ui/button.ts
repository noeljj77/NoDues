export type ButtonVariant = 'primary' | 'secondary' | 'plain';

const base =
  'inline-flex min-h-12 items-center justify-center gap-2 rounded-xl px-5 text-body font-semibold ' +
  'transition-[opacity,transform] duration-150 ease-ios active:scale-[0.98] active:opacity-70 ' +
  'disabled:opacity-40 disabled:active:scale-100';

const variants: Record<ButtonVariant, string> = {
  primary: 'bg-accent text-on-accent hover:opacity-90',
  secondary: 'bg-fill text-accent hover:bg-fill-strong',
  plain: 'min-h-11 px-2 text-accent hover:opacity-80',
};

/** Class names for a button or a link styled as one. */
export function buttonClass(variant: ButtonVariant = 'primary', extra = ''): string {
  return `${base} ${variants[variant]} ${extra}`.trim();
}
