import { forwardRef } from "react";
const styles = {
  // Primary: filled brand. Secondary: outlined with brand text. Ghost (tertiary): text only.
  // Danger: the error colour. `plain` and `solid` are kept for existing screens.
  primary:
    "bg-brand text-on-brand shadow-sm hover:bg-brand-dark disabled:bg-brand/50",
  solid: "bg-brand text-on-brand hover:bg-brand-dark disabled:bg-brand/50",
  plain:
    "bg-surface text-ink border border-line hover:bg-app disabled:text-ink-muted",
  secondary:
    "bg-transparent text-brand-ink border border-brand/40 hover:bg-brand-soft disabled:text-ink-muted disabled:border-line",
  danger:
    "bg-danger text-white shadow-sm hover:bg-danger/90 hover:shadow-card disabled:bg-danger/50",
  ghost:
    "bg-transparent text-brand-ink hover:bg-brand-soft disabled:text-ink-muted",
};
export const Button = forwardRef(function Button(
  {
    variant = "primary",
    loading = false,
    disabled,
    className = "",
    children,
    type = "button",
    ...rest
  },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={`inline-flex min-h-10 items-center justify-center gap-2 rounded-full px-4 text-secondary font-semibold transition disabled:cursor-not-allowed ${styles[variant]} ${className}`}
      {...rest}
    >
      {loading && (
        <span
          aria-hidden
          className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent"
        />
      )}
      {children}
    </button>
  );
});
