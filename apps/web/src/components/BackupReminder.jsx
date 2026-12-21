import { useQuery } from "@tanstack/react-query";
import { Icon } from "./Icons";
import { Link } from "react-router-dom";
import { api } from "../api/client";

/** Admin only: a yellow line when no backup was taken for 7 days (or ever). Nothing when fine. */
export function BackupReminder() {
  const q = useQuery({
    queryKey: ["backup", "status"],
    queryFn: () => api("/api/backup/status"),
    retry: false,
  });
  if (!q.data?.reminder) return null;
  const { daysSince } = q.data;
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-warning/30 bg-warning-soft px-4 py-3 text-sm text-warning"
    >
      <span className="flex items-center gap-2">
        <Icon name="alert" size={18} className="shrink-0 text-warning" />
        <span>
          {daysSince === null
            ? "No backup has been taken yet."
            : `The last backup was ${daysSince} days ago.`}{" "}
          Take one now so the school's records are safe.
        </span>
      </span>
      <Link
        to="/system-settings"
        className="rounded-lg bg-surface px-3 py-1 font-semibold text-brand-dark ring-1 ring-warning/30 transition hover:bg-warning-soft"
      >
        Open Backup &amp; Restore
      </Link>
    </div>
  );
}
