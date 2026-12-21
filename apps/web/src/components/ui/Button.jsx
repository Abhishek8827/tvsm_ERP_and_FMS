import { forwardRef } from "react";
const styles = {
  primary:
    "bg-brand-fill text-white hover:bg-brand-fill-hover disabled:bg-brand-fill/50",
  solid:
    "bg-brand-fill text-white hover:bg-brand-fill-hover disabled:bg-brand-fill/50",
  plain:
    "bg-surface text-ink border border-line hover:bg-app disabled:text-ink-muted",
  secondary:
    "bg-surface text-ink border border-line hover:bg-muted disabled:text-ink-muted",
  danger:
    "bg-danger-fill text-white hover:bg-danger-fill/90 disabled:bg-danger-fill/50",
  ghost: "bg-transparent text-brand hover:bg-brand/10 disabled:text-ink-muted",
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
      className={`inline-flex min-h-10 items-center justify-center gap-2 rounded-md px-4 text-sm font-medium transition disabled:cursor-not-allowed ${styles[variant]} ${className}`}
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
