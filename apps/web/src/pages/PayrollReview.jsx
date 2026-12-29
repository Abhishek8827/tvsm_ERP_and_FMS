import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Fragment, useState } from "react";
import { EMPLOYEE_GROUPS, EMPLOYEE_GROUP_LABEL, formatINR } from "@erp/shared";
import { api } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Select,
  Spinner,
  useToast,
} from "../components/ui";
import { printHtml } from "../lib/printHtml";
import { errorText } from "../lib/rupees";
import { saveBlob } from "../lib/saveFile";
import { SLIP_CSS, allSlipsHtml, salarySlipHtml } from "../lib/salarySlipHtml";
import { dateTimeText } from "../lib/dates";

const KIND_LABEL = { off: "Off", full: "Present", lc: "Late (LC)", half: "Half Day", absent: "Absent", leave: "Leave" }; // prettier-ignore
const KIND_TONE = { off: "neutral", full: "success", lc: "warning", half: "warning", absent: "danger", leave: "danger" }; // prettier-ignore
const ENTRY_LABEL = { leave: "Approved leave", missed_punch_ok: "Missed punch forgiven", advance: "Advance deduction", extra: "Extra" }; // prettier-ignore
const GROUP_OPTIONS = [{ value: "", label: "All groups" }].concat(
  EMPLOYEE_GROUPS.map((g) => ({ value: g, label: EMPLOYEE_GROUP_LABEL[g] })),
);
const money = (p) => (p === null || p === undefined ? "-" : formatINR(p));
const days = (n) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
const th = "px-3 py-2 font-medium";

function DayTable({ rows }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-xs">
        <thead className="text-ink-muted">
          <tr>
            {["Date", "IN", "OUT", "e-Time", "Result", "Why"].map((h) => (
              <th key={h} scope="col" className="px-2 py-1 font-medium">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((d) => (
            <tr key={d.day} className="border-t border-line">
              <td className="px-2 py-1">
                {d.date.slice(8)}/{d.date.slice(5, 7)}
              </td>
              <td className="px-2 py-1">{d.in ?? "-"}</td>
              <td className="px-2 py-1">{d.out ?? "-"}</td>
              <td className="px-2 py-1">{d.eTime || "-"}</td>
              <td className="px-2 py-1">
                <Badge tone={KIND_TONE[d.kind]}>{KIND_LABEL[d.kind]}</Badge>
              </td>
              <td className="px-2 py-1 text-ink-muted">{d.note}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The month's pay worked out fresh from the saved attendance. Saves nothing. */
export function PayrollReview({ month }) {
  const { canDo } = useAuth();
  const canWrite = canDo("payroll.write");
  const { notify } = useToast();
  const qc = useQueryClient();
  const [group, setGroup] = useState("");
  const [open, setOpen] = useState(null);
  const [asking, setAsking] = useState(null); // "finalize" | "reopen"
  const [reason, setReason] = useState("");
  const query = useQuery({
    queryKey: ["payroll-review", month],
    queryFn: () => api(`/api/payroll/review?month=${month}`),
  });
  const done = (msg) => {
    notify(msg, "success");
    setAsking(null);
    setReason("");
    qc.invalidateQueries({ queryKey: ["payroll-review", month] });
    qc.invalidateQueries({ queryKey: ["payroll-entries", month] });
    qc.invalidateQueries({ queryKey: ["payroll-attendance", month] });
  };
  const fail = (e) => {
    notify(errorText(e), "error");
    setAsking(null);
  };
  const finalize = useMutation({
    mutationFn: () =>
      api("/api/payroll/finalize", { method: "POST", body: { month } }),
    onSuccess: () => done("Month finalised."),
    onError: fail,
  });
  const reopen = useMutation({
    mutationFn: () =>
      api("/api/payroll/reopen", {
        method: "POST",
        body: { month, reason: reason.trim() },
      }),
    onSuccess: () => done("Month reopened."),
    onError: fail,
  });
  async function excel() {
    try {
      saveBlob(
        await api(`/api/payroll/export?month=${month}`, { blob: true }),
        `payroll-${month}.xlsx`,
      );
    } catch (e) {
      notify(errorText(e), "error");
    }
  }
  const slips = (html) =>
    printHtml({ html, css: SLIP_CSS, title: `Salary slips ${month}` }).catch(
      (e) => notify(errorText(e), "error"),
    );

  if (query.isLoading) return <Spinner label="Working out the month" />;
  if (query.isError)
    return <ErrorState message={query.error.message} onRetry={query.refetch} />;
  const data = query.data;
  if (!data.hasAttendance)
    return (
      <EmptyState
        title="No attendance saved for this month"
        description="Upload and save the e-Time Office PDF in the Attendance tab first."
      />
    );
  const rows = data.rows.filter((r) => !group || r.group === group);
  const t = data.totals;
  return (
    <div className="flex flex-col gap-4">
      <div className="rounded-md border border-line bg-white p-3 text-sm text-ink-muted">
        This is worked out fresh every time and{" "}
        <strong>nothing is saved</strong>. It uses the monthly settings,
        approved leave, casual leave (CL), advances and extras of this month.
        {data.settingsSource !== "saved" && (
          <span role="alert" className="mt-1 block text-warning">
            Monthly settings are not saved for this month, so no holidays are
            applied. Save the settings first or holidays will be counted as
            absences.
          </span>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-3 rounded-md border border-line bg-white p-3 text-sm">
        {data.finalized ? (
          <>
            <Badge tone="success">Finalised</Badge>
            <span className="text-ink-muted">
              {data.finalizedAt && `on ${dateTimeText(data.finalizedAt)}`}
              {data.finalizedByName && ` by ${data.finalizedByName}`}. These
              numbers are frozen.
            </span>
            <Button variant="secondary" onClick={excel}>
              Download Excel
            </Button>
            {canWrite && (
              <Button
                variant="secondary"
                onClick={() => slips(allSlipsHtml(data.rows, month))}
              >
                Print all salary slips
              </Button>
            )}
            {canDo("payroll.reopen") && (
              <Button variant="secondary" onClick={() => setAsking("reopen")}>
                Reopen month
              </Button>
            )}
          </>
        ) : (
          <>
            <Badge tone="warning">Not finalised</Badge>
            <span className="text-ink-muted">
              Excel and salary slips are available after the month is finalised.
            </span>
            {canWrite && (
              <Button
                disabled={data.blockers?.length > 0}
                onClick={() => setAsking("finalize")}
              >
                Finalise month
              </Button>
            )}
          </>
        )}
      </div>
      {!data.finalized && data.blockers?.length > 0 && (
        <div
          role="alert"
          className="rounded-md border border-danger/40 p-3 text-sm text-danger"
        >
          <p className="font-medium">The month cannot be finalised yet:</p>
          <ul className="list-disc pl-5">
            {data.blockers.map((b, i) => (
              <li key={i}>{b}</li>
            ))}
          </ul>
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card title="Employees">
          <p className="text-xl font-semibold">{t.employees}</p>
        </Card>
        <Card title="Gross">
          <p className="text-xl font-semibold">{money(t.grossPaise)}</p>
        </Card>
        <Card title="ESIC">
          <p className="text-xl font-semibold">{money(t.esiPaise)}</p>
        </Card>
        <Card title="Net payable">
          <p className="text-xl font-semibold">{money(t.netPaise)}</p>
        </Card>
      </div>
      {t.withoutSalary > 0 && (
        <p role="alert" className="text-sm text-danger">
          {t.withoutSalary} employee(s) have no salary line for this month, so
          their amount is blank.
        </p>
      )}
      <div className="max-w-xs">
        <Select
          label="Group"
          value={group}
          options={GROUP_OPTIONS}
          onChange={(e) => setGroup(e.target.value)}
        />
      </div>
      {rows.length === 0 ? (
        <EmptyState title="Nobody in this group" />
      ) : (
        <div className="glass overflow-x-auto rounded-lg shadow-card">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase tracking-wide text-ink-muted">
              <tr>
                {[
                  "Code",
                  "Name",
                  "Group",
                  "Present",
                  "Half",
                  "Absent",
                  "LC",
                  "Cut (days)",
                  "Gross",
                  "Earned",
                  "ESIC",
                  "Adjust",
                  "Net",
                  "",
                ].map((h) => (
                  <th key={h} scope="col" className={th}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const s = r.summary;
                const isOpen = open === r.employeeId;
                return (
                  <Fragment key={r.employeeId}>
                    <tr className="border-t border-line">
                      <td className="px-3 py-2">{r.empCode}</td>
                      <td className="px-3 py-2">
                        <button
                          type="button"
                          aria-expanded={isOpen}
                          className="text-left font-medium text-brand hover:underline"
                          onClick={() => setOpen(isOpen ? null : r.employeeId)}
                        >
                          {r.name}
                        </button>
                        {r.warnings.length > 0 && (
                          <>
                            {" "}
                            <Badge tone="warning">
                              {r.warnings.length} note
                              {r.warnings.length > 1 ? "s" : ""}
                            </Badge>
                          </>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        {EMPLOYEE_GROUP_LABEL[r.group] ?? r.group}
                      </td>
                      {s ? (
                        <>
                          <td className="px-3 py-2">{s.fullDays}</td>
                          <td className="px-3 py-2">{s.halfDays}</td>
                          <td className="px-3 py-2">
                            {s.absentDays + s.leaveDays}
                          </td>
                          <td className="px-3 py-2">{s.lcCount}</td>
                          <td className="px-3 py-2">{days(s.deductionDays)}</td>
                          <td className="px-3 py-2">{money(s.grossPaise)}</td>
                          <td className="px-3 py-2">{money(s.earnedPaise)}</td>
                          <td className="px-3 py-2">{money(s.esiPaise)}</td>
                          <td className="px-3 py-2">
                            {money(
                              s.extrasPaise +
                                (s.clEncashPaise ?? 0) -
                                s.advancesPaise,
                            )}
                          </td>
                          <td className="px-3 py-2 font-medium">
                            {money(s.netPaise)}
                          </td>
                        </>
                      ) : (
                        <td colSpan={10} className="px-3 py-2 text-danger">
                          {r.problem}
                        </td>
                      )}
                      <td className="px-3 py-2" />
                    </tr>
                    {isOpen && (
                      <tr className="border-t border-line bg-slate-50/60">
                        <td colSpan={14} className="px-3 py-3">
                          {r.warnings.length > 0 && (
                            <ul className="mb-3 list-disc pl-5 text-xs text-warning">
                              {r.warnings.map((w, i) => (
                                <li key={i}>{w}</li>
                              ))}
                            </ul>
                          )}
                          {s && (
                            <p className="mb-2 text-xs text-ink-muted">
                              Late-coming cut {days(s.lcDeductionDays)} day(s).
                              Sandwich days {s.sandwichDays}. Total cut{" "}
                              {days(s.deductionDays)} of {s.daysInMonth} days.{" "}
                              CL: {s.clAvailable} available, {s.clUsed} used,{" "}
                              {s.clRemaining} left.
                              {s.paperLateDays > 0 &&
                                ` Signed paper late: ${s.paperLateDays} extra day(s) cut.`}
                              {s.clEncashPaise > 0 &&
                                ` Unused CL paid with March: ${money(s.clEncashPaise)}.`}
                              {s.advancesPaise > 0 &&
                                ` Advance taken back: ${money(s.advancesPaise)}.`}
                              {r.advanceOutstandingPaise > 0 &&
                                ` Advance outstanding before this month: ${money(r.advanceOutstandingPaise)}; left for later: ${money(Math.max(0, r.advanceOutstandingPaise - s.advancesPaise))}.`}
                              {s.extrasPaise > 0 &&
                                ` Extras: ${money(s.extrasPaise)}.`}
                            </p>
                          )}
                          {r.entries?.length > 0 && (
                            <ul className="mb-3 list-disc pl-5 text-xs text-ink-muted">
                              {r.entries.map((x) => (
                                <li key={x.id}>
                                  {ENTRY_LABEL[x.type]}
                                  {x.date
                                    ? ` ${x.date.slice(8)}/${x.date.slice(5, 7)}`
                                    : ""}
                                  {x.amountPaise
                                    ? ` ${money(x.amountPaise)}`
                                    : ""}
                                  {x.note ? `: ${x.note}` : ""}
                                  {x.paperLate ? " (paper late)" : ""}
                                </li>
                              ))}
                            </ul>
                          )}
                          {data.finalized && canWrite && s && (
                            <Button
                              variant="secondary"
                              className="mb-3"
                              onClick={() => slips(salarySlipHtml(r, month))}
                            >
                              Print salary slip
                            </Button>
                          )}
                          <DayTable rows={r.days} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <ConfirmDialog
        open={asking === "finalize"}
        title={`Finalise ${month}?`}
        description="The pay of every employee is frozen as shown. The attendance and the leave, advance and extra entries of this month are locked. You can reopen it later with a reason."
        confirmLabel="Finalise"
        loading={finalize.isPending}
        onCancel={() => setAsking(null)}
        onConfirm={() => finalize.mutate()}
      />
      <ConfirmDialog
        open={asking === "reopen"}
        title={`Reopen ${month}?`}
        description="The frozen numbers are kept as history and the month is unlocked so it can be corrected. Finalise it again afterwards."
        confirmLabel="Reopen"
        tone="danger"
        requireReason
        onReasonChange={setReason}
        loading={reopen.isPending}
        onCancel={() => setAsking(null)}
        onConfirm={() => reopen.mutate()}
      />
    </div>
  );
}
