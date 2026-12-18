import type { ReactNode } from 'react';

interface GroupedListProps {
  header?: string;
  footer?: ReactNode;
  children: ReactNode;
}

/** An iOS inset grouped list, as in the Settings app. */
export function GroupedList({ header, footer, children }: GroupedListProps) {
  return (
    <section className="mt-6 first:mt-2">
      {header && <h2 className="px-4 pb-1.5 text-footnote text-label-2 uppercase">{header}</h2>}
      <ul className="divide-y divide-separator overflow-hidden rounded-card bg-surface">
        {children}
      </ul>
      {footer && <div className="px-4 pt-1.5 text-footnote text-label-2">{footer}</div>}
    </section>
  );
}

interface RowProps {
  label: string;
  value?: ReactNode;
}

export function Row({ label, value }: RowProps) {
  return (
    <li className="flex min-h-11 items-center justify-between gap-4 px-4 py-2.5 text-body">
      <span>{label}</span>
      {value !== undefined && <span className="text-right text-label-2">{value}</span>}
    </li>
  );
}
