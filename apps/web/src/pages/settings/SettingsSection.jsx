/** A numbered settings card: number, title, subtitle, then the section's content. */
export function SettingsSection({ no, id, title, subtitle, children }) {
  return (
    <section className="glass rounded-2xl p-5 shadow-card" aria-labelledby={`sec-${id}`}>
      <header className="mb-4 flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-blue-50 text-sm font-semibold text-brand-dark ring-1 ring-blue-100">
          {no}
        </span>
        <div className="min-w-0 flex-1">
          <h2 id={`sec-${id}`} className="text-base font-semibold text-ink">
            {title}
          </h2>
          <p className="text-sm text-ink-muted">{subtitle}</p>
        </div>
      </header>
      {children}
    </section>
  );
}
