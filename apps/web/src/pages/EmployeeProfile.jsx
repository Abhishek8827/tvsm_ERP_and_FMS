import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  EMPLOYEE_DOCUMENTS,
  EMPLOYEE_GROUP_LABEL,
  LEFT_REASONS,
  LEFT_REASON_LABEL,
  formatINR,
} from "@erp/shared";
import { api } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { parseRupees, todayInput } from "../lib/rupees";
import { dateText } from "./Employees";
import {
  Badge,
  Button,
  Card,
  Dialog,
  EmptyState,
  ErrorState,
  Input,
  Select,
  Spinner,
  useToast,
} from "../components/ui";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]; // prettier-ignore
const monthText = (m) => `${MONTHS[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}`;
const Row = ({ label, value }) => (
  <div>
    <dt className="text-xs text-ink-muted">{label}</dt>
    <dd className="text-sm text-ink">{value || "-"}</dd>
  </div>
);
const REASON_OPTIONS = LEFT_REASONS.map((r) => ({
  value: r,
  label: LEFT_REASON_LABEL[r],
}));

/** A raise or correction: always a NEW line, never an edit of an old one. */
function SalaryDialog({ id, onClose, onSaved }) {
  const { notify } = useToast();
  const [fromMonth, setFromMonth] = useState(todayInput().slice(0, 7));
  const [gross, setGross] = useState("");
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  async function save() {
    const g = parseRupees(gross);
    const bad = {};
    if (g.error || !g.paise)
      bad.gross = g.error ?? "Enter the new monthly gross";
    if (!fromMonth) bad.fromMonth = "Choose the month";
    if (reason.trim().length < 3) bad.reason = "Please give a reason";
    if (Object.keys(bad).length) return setErrors(bad);
    setBusy(true);
    try {
      await api(`/api/employees/${id}/salary`, {
        method: "POST",
        body: { fromMonth, grossPaise: g.paise, reason: reason.trim() },
      });
      notify("Salary line added.", "success");
      onSaved();
    } catch (e) {
      setErrors({ ...(e.fields ?? {}), form: e.message });
      setBusy(false);
    }
  }
  return (
    <Dialog
      open
      title="Add salary change"
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={busy} onClick={save}>
            Save
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <Input
          label="Starts from month"
          type="month"
          value={fromMonth}
          onChange={(e) => setFromMonth(e.target.value)}
          error={errors.fromMonth}
        />
        <Input
          label="New monthly gross (₹)"
          inputMode="decimal"
          value={gross}
          onChange={(e) => setGross(e.target.value)}
          error={errors.gross ?? errors.grossPaise}
        />
        <Input
          label="Reason"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          error={errors.reason}
        />
        {errors.form && (
          <p role="alert" className="text-xs text-danger">
            {errors.form}
          </p>
        )}
        <p className="text-xs text-ink-muted">
          Old lines stay as they are. Payroll uses the line that has started for
          that month.
        </p>
      </div>
    </Dialog>
  );
}

function LeaveDialog({ id, joiningDate, onClose, onSaved }) {
  const { notify } = useToast();
  const [leftAt, setLeftAt] = useState(todayInput());
  const [reason, setReason] = useState("resigned");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function save() {
    if (!leftAt) return setError("Choose the last working date");
    if (leftAt < String(joiningDate).slice(0, 10))
      return setError("Left date cannot be before the joining date");
    setBusy(true);
    try {
      await api(`/api/employees/${id}/leave`, {
        method: "POST",
        body: { leftAt, reason, ...(note.trim() ? { note: note.trim() } : {}) },
      });
      notify("Marked as left.", "success");
      onSaved();
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  }
  return (
    <Dialog
      open
      title="Mark as left"
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="danger" loading={busy} onClick={save}>
            Mark as left
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <Input
          label="Last working date"
          type="date"
          value={leftAt}
          onChange={(e) => setLeftAt(e.target.value)}
        />
        <Select
          label="Reason"
          options={REASON_OPTIONS}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
        <Input
          label="Note (optional)"
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
        {error && (
          <p role="alert" className="text-xs text-danger">
            {error}
          </p>
        )}
        <p className="text-xs text-ink-muted">
          The record is kept. The employee leaves the active list and payroll.
        </p>
      </div>
    </Dialog>
  );
}

/** One employee: details, salary history, documents checklist. Principal only looks. */
export function EmployeeProfile() {
  const { id } = useParams();
  const { role, canDo } = useAuth();
  const isAdmin = role === "admin"; // bank details are for the Admin only
  const canWrite = canDo("employee.write");
  const { notify } = useToast();
  const queryClient = useQueryClient();
  const [dialog, setDialog] = useState(null); // 'salary' | 'leave'

  const query = useQuery({
    queryKey: ["employee", id],
    queryFn: () => api(`/api/employees/${id}`),
  });
  const refresh = async () => {
    setDialog(null);
    await queryClient.invalidateQueries({ queryKey: ["employee", id] });
    await queryClient.invalidateQueries({ queryKey: ["employees"] });
  };
  const reactivate = useMutation({
    mutationFn: () =>
      api(`/api/employees/${id}/reactivate`, { method: "POST", body: {} }),
    onSuccess: async () => {
      await refresh();
      notify("Employee is active again.", "success");
    },
    onError: (e) => notify(e.message, "error"),
  });
  const docs = useMutation({
    mutationFn: (documents) =>
      api(`/api/employees/${id}`, { method: "PATCH", body: { documents } }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["employee", id] });
    },
    onError: (e) => notify(e.message, "error"),
  });

  if (query.isPending) return <Spinner label="Loading employee" />;
  if (query.isError)
    return (
      <ErrorState
        message={query.error.message}
        onRetry={() => void query.refetch()}
      />
    );
  const e = query.data;
  const toggleDoc = (key) =>
    docs.mutate(
      e.documents.includes(key)
        ? e.documents.filter((k) => k !== key)
        : [...e.documents, key],
    );

  return (
    <div className="flex max-w-4xl flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-3 text-2xl font-semibold text-ink">
            {e.name}
            {e.status === "active" ? (
              <Badge tone="success">Active</Badge>
            ) : (
              <Badge tone="danger">
                Left · {LEFT_REASON_LABEL[e.leftReason] ?? ""} ·{" "}
                {dateText(e.leftAt)}
              </Badge>
            )}
          </h1>
          <p className="text-sm text-ink-muted">
            {e.designation} · {EMPLOYEE_GROUP_LABEL[e.group]} · e-Time code{" "}
            {e.empCode}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            to="/employees"
            className="inline-flex min-h-10 items-center rounded-lg px-4 text-sm text-ink hover:bg-app"
          >
            Back to list
          </Link>
          {canWrite && (
            <>
              <Link
                to={`/employees/${id}/edit`}
                className="inline-flex min-h-10 items-center rounded-lg bg-brand px-4 text-sm font-medium text-white hover:bg-brand-dark"
              >
                Edit
              </Link>
              {e.status === "active" ? (
                <Button variant="danger" onClick={() => setDialog("leave")}>
                  Mark as left
                </Button>
              ) : (
                <Button
                  variant="secondary"
                  loading={reactivate.isPending}
                  onClick={() => reactivate.mutate()}
                >
                  Make active again
                </Button>
              )}
            </>
          )}
        </div>
      </div>

      <Card title="Details">
        <dl className="grid gap-3 sm:grid-cols-3">
          <Row label="Father / husband" value={e.fatherName} />
          <Row label="Gender" value={e.gender} />
          <Row
            label="Date of birth"
            value={e.dateOfBirth ? dateText(e.dateOfBirth) : null}
          />
          <Row label="Phone" value={e.phone} />
          <Row label="Joined" value={dateText(e.joiningDate)} />
          <Row
            label="ESIC"
            value={e.esicApplies ? "Applies" : "Does not apply"}
          />
          <Row label="Aadhaar" value={e.aadhaar} />
          <Row label="PAN" value={e.pan} />
          {isAdmin && <Row label="Bank account" value={e.bankAccount} />}
          {isAdmin && <Row label="IFSC" value={e.ifsc} />}
          <div className="sm:col-span-3">
            <Row label="Address" value={e.address} />
          </div>
        </dl>
        {!isAdmin && (
          <p className="mt-3 text-xs text-ink-muted">
            Aadhaar and PAN are shown masked. Bank details are for the Admin
            only.
          </p>
        )}
      </Card>

      <Card
        title="Salary history"
        subtitle="Monthly gross. A line applies from its month until the next line starts."
        actions={
          canWrite && (
            <Button onClick={() => setDialog("salary")}>
              Add salary change
            </Button>
          )
        }
      >
        {e.salary.length === 0 ? (
          <EmptyState
            title="No salary line yet"
            description="Add the first line to start payroll for this employee."
          />
        ) : (
          <table className="w-full text-sm">
            <thead className="text-left text-xs uppercase text-ink-muted">
              <tr>
                <th className="py-1">From</th>
                <th className="py-1 text-right">Gross / month</th>
                <th className="py-1 pl-4">Reason</th>
                <th className="py-1">Added by</th>
              </tr>
            </thead>
            <tbody>
              {e.salary.map((s, i) => (
                <tr key={s.id} className="border-t border-line">
                  <td className="py-2">
                    {monthText(s.fromMonth)}{" "}
                    {i === 0 && <Badge tone="info">Current</Badge>}
                  </td>
                  <td className="py-2 text-right font-medium">
                    {formatINR(s.grossPaise)}
                  </td>
                  <td className="py-2 pl-4">{s.reason ?? "-"}</td>
                  <td className="py-2">{s.createdByName ?? "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      <Card
        title="Documents received"
        subtitle="A checklist only. No files are stored here."
      >
        <div className="grid gap-2 sm:grid-cols-2">
          {EMPLOYEE_DOCUMENTS.map((d) => (
            <label
              key={d.key}
              className="flex items-center gap-2 text-sm text-ink"
            >
              <input
                type="checkbox"
                checked={e.documents.includes(d.key)}
                disabled={!canWrite || docs.isPending}
                onChange={() => toggleDoc(d.key)}
              />
              {d.label}
            </label>
          ))}
        </div>
      </Card>

      {dialog === "salary" && (
        <SalaryDialog
          id={id}
          onClose={() => setDialog(null)}
          onSaved={refresh}
        />
      )}
      {dialog === "leave" && (
        <LeaveDialog
          id={id}
          joiningDate={e.joiningDate}
          onClose={() => setDialog(null)}
          onSaved={refresh}
        />
      )}
    </div>
  );
}
