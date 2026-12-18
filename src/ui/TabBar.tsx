import { NavLink } from 'react-router';
import { Clock, Receipt, Settings, Users, type LucideIcon } from 'lucide-react';

interface Tab {
  to: string;
  label: string;
  icon: LucideIcon;
}

const tabs: readonly Tab[] = [
  { to: '/', label: 'Bills', icon: Receipt },
  { to: '/history', label: 'History', icon: Clock },
  { to: '/friends', label: 'Friends', icon: Users },
  { to: '/settings', label: 'Settings', icon: Settings },
];

export function TabBar() {
  return (
    <nav
      aria-label="Main"
      className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-separator bg-bar backdrop-blur-xl"
    >
      <ul className="mx-auto grid max-w-xl grid-cols-4">
        {tabs.map(({ to, label, icon: Icon }) => (
          <li key={to}>
            <NavLink
              to={to}
              end={to === '/'}
              className={({ isActive }) =>
                `flex min-h-[3.1rem] flex-col items-center justify-center gap-0.5 text-[0.625rem] font-medium transition-opacity active:opacity-60 ${
                  isActive ? 'text-accent' : 'text-label-2'
                }`
              }
            >
              <Icon aria-hidden size={24} strokeWidth={2} />
              {label}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}
