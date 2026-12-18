import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  children: ReactNode;
  actions?: ReactNode;
}

export function EmptyState({ icon: Icon, title, children, actions }: EmptyStateProps) {
  return (
    <section className="flex flex-col items-center px-4 pt-16 pb-8 text-center">
      <Icon aria-hidden size={48} strokeWidth={1.5} className="mb-4 text-label-3" />
      <h2 className="text-title-3 font-semibold text-balance">{title}</h2>
      <p className="mt-2 max-w-[32ch] text-subhead text-pretty text-label-2">{children}</p>
      {actions && <div className="mt-6 flex w-full max-w-xs flex-col gap-3">{actions}</div>}
    </section>
  );
}
