import { DatePill } from "./DatePill";

/**
 * The top of every page: one title (the page's only h1), an optional one-line explanation as
 * children, and the page's main actions on the right. Same size, spacing and wrapping everywhere,
 * so the person always finds the title and the main button in the same place.
 */
export function PageHeader({
  title,
  children,
  actions,
  icon,
  showDate = false,
}) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 className="flex items-center gap-2 text-page-title text-ink md:text-page-title-wide">
          {icon}
          {title}
        </h1>
        {showDate && <DatePill className="mt-2" />}
        {children && (
          <p className="mt-1 text-secondary text-ink-muted">{children}</p>
        )}
      </div>
      {actions && (
        <div className="flex flex-wrap items-center gap-2">{actions}</div>
      )}
    </div>
  );
}
