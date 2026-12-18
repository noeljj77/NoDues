import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { ChevronLeft } from 'lucide-react';

interface ScreenProps {
  title: string;
  children: ReactNode;
  /** Shows a back button in the nav bar. */
  back?: { to: string; label: string };
  /** A control on the trailing side of the nav bar. */
  action?: ReactNode;
  /** A bar fixed to the bottom of the screen for the main action, used where there's no tab bar. */
  footer?: ReactNode;
}

/**
 * An iOS screen with a large title that collapses into a compact,
 * translucent nav bar once it scrolls under the bar.
 */
export function Screen({ title, children, back, action, footer }: ScreenProps) {
  const barRef = useRef<HTMLElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      const bar = barRef.current;
      const heading = titleRef.current;
      if (!bar || !heading) return;
      setCollapsed(heading.getBoundingClientRect().bottom <= bar.getBoundingClientRect().bottom);
    };
    const onScroll = () => {
      if (frame === 0) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <div
      className={`min-h-dvh ${
        footer
          ? 'pb-[calc(env(safe-area-inset-bottom)+10rem)]'
          : 'pb-[calc(env(safe-area-inset-bottom)+4.5rem)]'
      }`}
    >
      <header
        ref={barRef}
        className={`pt-safe sticky top-0 z-20 border-b transition-[background-color,border-color] duration-200 ${
          collapsed ? 'border-separator bg-bar backdrop-blur-xl' : 'border-transparent'
        }`}
      >
        <div className="px-safe relative flex h-11 items-center justify-center">
          {back && (
            <Link
              to={back.to}
              className="absolute left-1 flex min-h-11 items-center pr-2 text-body text-accent active:opacity-60"
            >
              <ChevronLeft aria-hidden size={28} strokeWidth={2.25} />
              {back.label}
            </Link>
          )}
          <span
            aria-hidden
            className={`truncate text-body font-semibold transition-opacity duration-200 ${
              collapsed ? 'opacity-100' : 'opacity-0'
            }`}
          >
            {title}
          </span>
          {action && <div className="absolute right-2 flex items-center">{action}</div>}
        </div>
      </header>
      <main className="px-safe">
        <h1 ref={titleRef} className="pt-1 pb-3 text-large-title font-bold">
          {title}
        </h1>
        {children}
      </main>
      {footer && (
        <footer className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-separator bg-bar backdrop-blur-xl">
          <div className="px-safe mx-auto max-w-xl py-3">{footer}</div>
        </footer>
      )}
    </div>
  );
}
