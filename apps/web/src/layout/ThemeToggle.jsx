import { Moon, Sun } from "lucide-react";
import { HoverTip } from "../components/ui";
import { useTheme } from "./theme";

/** Light / Dark switch for the header. */
export function ThemeToggle() {
  const { theme, toggle } = useTheme();
  const dark = theme === "dark";
  const label = dark ? "Switch to light mode" : "Switch to dark mode";
  return (
    <HoverTip label={label} side="bottom">
      <button
        type="button"
        aria-label={label}
        aria-pressed={dark}
        onClick={toggle}
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-brand-soft text-brand-dark ring-1 ring-brand/20 transition-colors hover:bg-brand-soft hover:ring-brand/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2"
      >
        {dark ? (
          <Sun size={18} aria-hidden="true" />
        ) : (
          <Moon size={18} aria-hidden="true" />
        )}
      </button>
    </HoverTip>
  );
}
