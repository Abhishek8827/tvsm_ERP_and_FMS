import { Menu } from "lucide-react";
import { NavLink } from "react-router-dom";

/**
 * The phone's bottom tab bar (under 768 px, standard 7.2). `items` are { to, label, icon } (an
 * icon element) and come from the role's own sidebar, so a person only sees pages they may open.
 * `onMore` adds a "More" tab that opens the full menu. The open page is marked by a bar above the
 * icon, a bold name and aria-current, so it never depends on colour alone. The page below it keeps
 * room for the bar (see the padding in the shell) and the phone's safe area.
 */
export function BottomNav({ items, onMore, label = "Quick links" }) {
  const tab =
    "relative flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 px-1 text-[0.6875rem] leading-tight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-inset";
  return (
    <nav
      aria-label={label}
      className="fixed inset-x-0 bottom-0 z-30 flex border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] md:hidden"
    >
      {items.map((i) => (
        <NavLink
          key={i.to}
          to={i.to}
          end={i.to === "/"}
          className={({ isActive }) =>
            `${tab} ${isActive ? "font-bold text-brand-ink" : "font-medium text-ink-muted"}`
          }
        >
          {({ isActive }) => (
            <>
              {isActive && (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-4 top-0 h-0.5 rounded-full bg-brand"
                />
              )}
              {i.icon}
              <span className="max-w-full truncate">{i.label}</span>
            </>
          )}
        </NavLink>
      ))}
      {onMore && (
        <button
          type="button"
          onClick={onMore}
          className={`${tab} font-medium text-ink-muted`}
        >
          <Menu size={20} strokeWidth={1.8} aria-hidden="true" />
          <span>More</span>
        </button>
      )}
    </nav>
  );
}
