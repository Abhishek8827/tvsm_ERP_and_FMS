/**
 * The top of every page: one title (the page's only h1), an optional one-line explanation as
 * children, and the page's main actions on the right. Same size, spacing and wrapping everywhere,
 * so the person always finds the title and the main button in the same place.
 */
export function PageHeader({ title, children, actions, icon }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="flex items-center gap-2 text-2xl font-semibold text-ink">
          {icon}
          {title}
        </h1>
        {children && <p className="mt-1 text-sm text-ink-muted">{children}</p>}
      </div>
      {actions && (
        <div className="flex flex-wrap items-center gap-2">{actions}</div>
      )}
    </div>
  );
}
