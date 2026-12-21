import { NavItem } from "./NavItem";

/**
 * A sidebar category (light sidebar). Open: a small grey heading that opens and closes, with its
 * links below. Collapsed (icon-only sidebar): no heading, just the icons with a thin divider.
 */
export function NavGroup({
  id,
  label,
  items,
  open,
  onToggle,
  onNavigate,
  collapsed = false,
}) {
  if (collapsed)
    return (
      <div
        role="group"
        aria-label={label}
        className="mt-1 flex flex-col gap-1 border-t border-line pt-2"
      >
        {items.map((i) => (
          <NavItem
            key={i.key}
            to={i.path}
            label={i.label}
            icon={i.key}
            soon={i.soon}
            collapsed
            onNavigate={onNavigate}
          />
        ))}
      </div>
    );
  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={`nav-group-${id}`}
        onClick={onToggle}
        className="flex min-h-9 w-full items-center justify-between rounded-md px-3 text-xs font-semibold uppercase tracking-wider text-ink-muted transition-colors duration-150 hover:bg-brand-soft hover:text-brand-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-1"
      >
        <span>{label}</span>
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className={`transition-transform ${open ? "rotate-180" : ""}`}
        >
          <path
            d="m6 9 6 6 6-6"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>
      {open && (
        <div id={`nav-group-${id}`} className="mt-1 flex flex-col gap-1">
          {items.map((i) => (
            <NavItem
              key={i.key}
              to={i.path}
              label={i.label}
              icon={i.key}
              soon={i.soon}
              onNavigate={onNavigate}
            />
          ))}
        </div>
      )}
    </div>
  );
}
