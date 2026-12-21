import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { api } from "../api/client";
import { useAuth } from "../auth/AuthContext";

/**
 * Bell in the top bar (Admin only: the Admin is the only one who decides things). It opens the
 * Approvals page; the red dot shows when anything is waiting there. It reads the same overview
 * the Dashboard uses, so it adds no extra request on the Dashboard.
 */
export function NotificationBell({ compact = false, className = "" }) {
  const { role } = useAuth();
  const q = useQuery({
    queryKey: ["dashboard", "overview"],
    queryFn: () => api("/api/dashboard/overview"),
    enabled: role === "admin",
    refetchInterval: 60_000,
    retry: false,
  });
  // Same query as the Approvals page, so both show one answer.
  const certs = useQuery({
    queryKey: ["cert-requests", "pending-approvals"],
    queryFn: () => api("/api/certificate-requests?status=pending&pageSize=50"),
    enabled: role === "admin",
    refetchInterval: 60_000,
    retry: false,
  });
  if (role !== "admin") return null;
  const p = q.data?.pending;
  const certCount = certs.data?.total ?? certs.data?.rows?.length ?? 0;
  const approvals =
    (p ? (p.cancellations ?? 0) + (p.vouchers ?? 0) + (p.reversals ?? 0) : 0) +
    certCount;
  const unlinked = p?.unlinkedPayers ?? 0; // new students who paid but are not admitted yet
  const waiting = approvals + unlinked;
  const note = [
    approvals ? `${approvals} waiting for a decision` : "",
    unlinked
      ? `${unlinked} new student${unlinked === 1 ? "" : "s"} paid but not linked yet`
      : "",
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <Link
      to={approvals || !unlinked ? "/approvals" : "/new-admissions"}
      aria-label={waiting ? `Alerts: ${note}` : "Alerts: nothing waiting"}
      title={waiting ? note : "Nothing is waiting for a decision"}
      className={`relative flex shrink-0 items-center justify-center rounded-md text-ink transition-colors duration-150 hover:bg-brand-soft hover:text-brand-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 ${compact ? "h-10 w-10" : "h-9 w-9"} ${className}`}
    >
      <svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
      >
        <path
          d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15L6 16zM10 20a2 2 0 0 0 4 0"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      {waiting > 0 && (
        <span
          data-testid="bell-dot"
          className="absolute right-2 top-2 h-2.5 w-2.5 rounded-full bg-danger-fill ring-2 ring-white"
        />
      )}
    </Link>
  );
}
