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
            {title && <h2 className="text-card-title text-ink">{title}</h2>}
            {subtitle && (
              <p className="text-secondary text-ink-muted">{subtitle}</p>
            )}
          </div>
          {actions}
        </header>
      )}
      {children}
    </section>
  );
}
const dots = {
  success: "bg-success",
  warning: "bg-warning",
  danger: "bg-danger",
};
/**
 * Stat tile: a small label and a big value. `value` is always passed in from API data, never
 * hardcoded. `caption` carries the period or comparison. `tone` adds a status dot before the label
 * and is only for a metric that IS a status (the label says what it is, the dot only reinforces).
 */
export function StatCard({ label, value, caption, tone }) {
  return (
    <div className="glass glass-lift min-w-0 rounded-compact p-4 shadow-card hover:shadow-lift">
      <p className="flex items-center gap-1.5 text-secondary text-ink-muted">
        {tone && (
          <span
            aria-hidden="true"
            className={`h-2 w-2 shrink-0 rounded-full ${dots[tone]}`}
          />
        )}
        {label}
      </p>
      <p className="mt-1 break-words text-big-number text-ink">{value}</p>
      {caption && (
        <p className="mt-1 text-label font-normal text-ink-muted">{caption}</p>
      )}
    </div>
  );
}
