const tones = {
  success: "bg-success-soft text-success",
  warning: "bg-warning-soft text-warning",
  danger: "bg-danger-soft text-danger",
  info: "bg-brand-soft text-brand-ink",
  neutral: "bg-ink/5 text-ink-muted",
  // holiday / highlight: the standard's "special" pair (brand fill, on-brand text)
  special: "bg-brand text-on-brand",
};
/** Status chip (fully rounded, weight 600). Text always carries the meaning; colour only reinforces it. */
export function Badge({ tone = "neutral", children }) {
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-label ${tones[tone]}`}
    >
      {children}
    </span>
  );
}
