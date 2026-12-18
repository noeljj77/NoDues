import { Minus, Plus } from 'lucide-react';

interface StepperProps {
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
  /** What is being counted, e.g. "Butter Naan quantity". */
  label: string;
}

/** An iOS-style − value + stepper with 44 pt buttons. */
export function Stepper({ value, min, max, onChange, label }: StepperProps) {
  const button =
    'grid h-11 w-11 place-items-center text-accent transition-opacity active:opacity-50 disabled:text-label-3 disabled:active:opacity-100';
  return (
    <div role="group" aria-label={label} className="flex items-center rounded-full bg-fill">
      <button
        type="button"
        className={button}
        aria-label={`Decrease ${label}`}
        disabled={value <= min}
        onClick={() => {
          onChange(Math.max(min, value - 1));
        }}
      >
        <Minus aria-hidden size={18} strokeWidth={2.5} />
      </button>
      <output aria-live="polite" className="money min-w-5 text-center text-body font-semibold">
        {value}
      </output>
      <button
        type="button"
        className={button}
        aria-label={`Increase ${label}`}
        disabled={value >= max}
        onClick={() => {
          onChange(Math.min(max, value + 1));
        }}
      >
        <Plus aria-hidden size={18} strokeWidth={2.5} />
      </button>
    </div>
  );
}
