import { Link } from "react-router-dom";

/**
 * A record shown inside another screen (receipt no., student, voucher) is always a link to that record.
 * With no target (an old row, or a record that no longer has a page) it shows plain text.
 */
export function EntityLink({ to, children, className = "" }) {
  if (!to) return <>{children}</>;
  return (
    <Link
      to={to}
      className={`font-medium text-brand-ink hover:underline focus-visible:underline ${className}`}
    >
      {children}
    </Link>
  );
}

export const links = {
  student: (id) => (id ? `/students/${id}` : null),
  receipt: (id) => (id ? `/receipts/${id}` : null),
  voucher: (id) => (id ? `/expense-vouchers/${id}` : null),
};
