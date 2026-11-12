import { Moon, Sun } from 'lucide-react';
import { HoverTip } from '../components/ui';
import { useTheme } from './theme';

/** Light / Dark switch for the header. */
export function ThemeToggle() {
  const { theme, toggle } = useTheme();
  const dark = theme === 'dark';
  const label = dark ? 'Switch to light mode' : 'Switch to dark mode';
  return (
    <HoverTip label={label} side="bottom">
      <button
        type="button"
        aria-label={label}
        aria-pressed={dark}
        onClick={toggle}
        className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-brand-dark ring-1 ring-blue-100 transition hover:-translate-y-px hover:scale-105 hover:shadow-md hover:ring-blue-300 active:scale-100"
      >
        {dark ? <Sun size={18} aria-hidden="true" /> : <Moon size={18} aria-hidden="true" />}
      </button>
    </HoverTip>
  );
}
