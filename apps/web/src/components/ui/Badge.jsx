const tones = {
  success: "bg-success-soft text-success ring-1 ring-success/20",
  warning: "bg-warning-soft text-warning ring-1 ring-warning/30",
  danger: "bg-danger-soft text-danger ring-1 ring-danger/20",
  info: "bg-brand-soft text-brand ring-1 ring-brand/20",
  neutral: "bg-muted text-ink-muted ring-1 ring-line",
};
/** Status chip. Text always carries the meaning; colour is only reinforcement. */
export function Badge({ tone = "neutral", children }) {
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${tones[tone]}`}
    >
      {children}
    </span>
  );
}
