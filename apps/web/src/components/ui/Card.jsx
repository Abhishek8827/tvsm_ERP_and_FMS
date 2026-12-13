import { IconTile } from "../Icons";

export function Card({
  title,
  subtitle,
  actions,
  icon,
  center = false,
  className = "",
  padding = "p-5",
  children,
}) {
  return (
    <section
      className={`glass rounded-card ${padding} shadow-card ${className}`}
    >
      {(title || actions) && (
        <header
          className={`mb-4 flex items-start gap-3 ${center ? "justify-center text-center" : "justify-between"}`}
        >
          {icon && <IconTile name={icon} />}
          <div className="min-w-0 flex-1">
            {title && (
              <h2 className="text-base font-semibold text-ink">{title}</h2>
            )}
            {subtitle && <p className="text-sm text-ink-muted">{subtitle}</p>}
          </div>
          {actions}
        </header>
      )}
      {children}
    </section>
  );
}
/** Headline number with a caption. `value` is always passed in from API data, never hardcoded. */
export function StatCard({ label, value, caption }) {
  return (
    <div className="glass glass-lift min-w-0 rounded-card p-4 shadow-card hover:shadow-lift">
      <p className="text-sm text-ink-muted">{label}</p>
      <p className="mt-1 text-xl font-semibold break-words text-ink 2xl:text-2xl">
        {value}
      </p>
      {caption && <p className="mt-1 text-xs text-ink-muted">{caption}</p>}
    </div>
  );
}
