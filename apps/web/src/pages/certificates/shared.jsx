import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { classLabel, formatINR } from "@erp/shared";
import { api } from "../../api/client";
import { Button, Input } from "../../components/ui";
import { CERT_CSS } from "../../lib/certificateHtml";
import { approveAfter } from "../../lib/approveAfter";
import { errorText } from "../../lib/rupees";
import { useDebouncedValue } from "../../lib/useDebouncedValue";

export const money = (p) => formatINR(p ?? 0, { hideZeroPaise: true });
export const slText = (n) => String(n).padStart(4, "0");

/** Find one student by name or Sch. no. `onlyActive` for the Bonafide. */
export function StudentPicker({ onPick, onlyActive }) {
  const [search, setSearch] = useState("");
  const q = useDebouncedValue(search.trim());
  const found = useQuery({
    queryKey: ["cert-student-search", q, onlyActive],
    queryFn: () =>
      api(
        `/api/students?${onlyActive ? "status=active&" : ""}pageSize=8&q=${encodeURIComponent(q)}`,
      ),
    enabled: q.length >= 2,
  });
  return (
    <div className="flex flex-col gap-3">
      <Input
        label="Find student (name or Sch. no.)"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Type at least 2 letters"
      />
      {found.isLoading && (
        <p className="text-sm text-ink-muted">Searching...</p>
      )}
      {found.isError && (
        <p className="text-sm text-danger">{errorText(found.error)}</p>
      )}
      {found.data && found.data.rows.length === 0 && (
        <p className="text-sm text-ink-muted">No student found.</p>
      )}
      <ul className="flex flex-col divide-y divide-line">
        {found.data?.rows.map((s) => (
          <li key={s.id}>
            <button
              type="button"
              onClick={() => onPick(s)}
              className="flex w-full items-center justify-between gap-3 px-2 py-2 text-left hover:bg-app"
            >
              <span>
                <b>{s.name}</b>{" "}
                <span className="text-ink-muted">· Sch. {s.admissionNo}</span>
              </span>
              <span className="text-sm text-ink-muted">
                {classLabel(s.classKey)}
                {s.section ? ` - ${s.section}` : ""}
                {s.status === "inactive" ? " · inactive" : ""}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** On-screen preview in its own page (iframe) so the print CSS cannot leak into the app. */
export function PreviewDialog({
  open,
  title,
  html,
  onClose,
  onPrint,
  printing,
  canPrint,
  extra,
  notice,
  footer,
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="absolute inset-0 bg-black/50"
        onClick={onClose}
        aria-hidden
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="relative flex h-[90vh] w-full max-w-4xl flex-col gap-3 rounded-card bg-surface p-4 shadow-xl"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold text-ink">{title}</h2>
          <div className="flex flex-wrap gap-2">
            {extra}
            {canPrint && (
              <Button onClick={onPrint} loading={printing}>
                Print / Save as PDF
              </Button>
            )}
            <Button variant="secondary" onClick={onClose}>
              Close
            </Button>
          </div>
        </div>
        {notice}
        <iframe
          title="Certificate preview"
          className="min-h-0 flex-1 rounded border border-line bg-surface"
          srcDoc={`<!doctype html><html><head><meta charset="utf-8"><style>${CERT_CSS} body{padding:8px}</style></head><body>${html}</body></html>`}
        />
        {footer !== null && !canPrint && (
          <p className="text-xs text-ink-muted">
            {footer ??
              "You can look at this certificate here. Only the Admin can print it."}
          </p>
        )}
      </div>
    </div>
  );
}

/**
 * The Admin asks and the request is approved at once (the Principal is read-only). If the approval
 * step fails the request stays waiting and the Admin can approve it from the requests list.
 */
export async function askAndApprove(asking) {
  const created = await asking;
  if (created.status !== "pending") return { ...created, approveError: null };
  const { result, approveError } = await approveAfter(
    created,
    `/api/certificate-requests/${created.id}/approve`,
  );
  return { ...created, ...result, approveError };
}
export function notifyIssued(notify, r) {
  if (r.approveError)
    notify(
      `Request saved, but approving it failed: ${errorText(r.approveError)} Approve it from the requests list.`,
      "error",
    );
  else
    notify(
      `Done. ${r.certificateNumber ? `Number ${r.certificateNumber} is ` : ""}ready to print.`,
      "success",
    );
}
