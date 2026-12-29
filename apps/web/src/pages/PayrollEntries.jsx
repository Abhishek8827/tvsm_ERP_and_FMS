import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { formatINR, sessionOfMonth } from "@erp/shared";
import { api } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { parseRupees } from "../lib/rupees";
import {
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Input,
  Select,
  Spinner,
  useToast,
} from "../components/ui";

const TYPE_LABEL = { leave: "Approved leave", missed_punch_ok: "Missed punch (signed application)", advance: "Advance deduction (take back)", extra: "Extra (add)" }; // prettier-ignore
const TYPE_OPTIONS = Object.entries(TYPE_LABEL).map(([value, label]) => ({
  value,
  label,
}));
const dateText = (d) =>
  d ? `${d.slice(8)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : "-";

function EntryForm({ month, employees, onSaved }) {
  const { notify } = useToast();
  const blank = {
    employeeId: "",
    type: "leave",
    date: "",
    paperLate: false,
    amount: "",
    note: "",
  };
  const [f, setF] = useState(blank);
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState("");
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const money = f.type === "advance" || f.type === "extra";
  const save = useMutation({
    mutationFn: (body) => api("/api/payroll/entries", { method: "POST", body }),
    onSuccess: () => {
      notify("Entry added.", "success");
      setF({ ...blank, employeeId: f.employeeId, type: f.type });
      setErrors({});
      setFormError("");
      onSaved();
    },
    onError: (e) => {
      setErrors(e.fields ?? {});
      setFormError(e.message);
    },
  });
  function submit() {
    const bad = {};
    if (!f.employeeId) bad.employeeId = "Choose the employee";
    const body = {
      month,
      employeeId: f.employeeId,
      type: f.type,
      note: f.note.trim(),
    };
    if (money) {
      const a = parseRupees(f.amount);
      if (a.error || !a.paise) bad.amountPaise = a.error ?? "Enter an amount";
      else body.amountPaise = a.paise;
      if (body.note.length < 3) bad.note = "Please write a short note";
    } else {
      if (!f.date) bad.date = "Choose the date";
      else body.date = f.date;
      if (f.type === "leave") body.paperLate = f.paperLate;
    }
    setErrors(bad);
    setFormError("");
    if (Object.keys(bad).length === 0) save.mutate(body);
  }
  return (
    <Card title="Add an entry">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Select
          label="Employee"
          value={f.employeeId}
          onChange={(e) => set("employeeId", e.target.value)}
          error={errors.employeeId}
          options={[{ value: "", label: "Choose..." }].concat(employees.map((e) => ({ value: e.id, label: `${e.name} (${e.empCode})` })))} // prettier-ignore
        />
        <Select
          label="Type"
          value={f.type}
          onChange={(e) => set("type", e.target.value)}
          options={TYPE_OPTIONS}
        />
        {money ? (
          <>
            <Input
              label="Amount (₹)"
              inputMode="decimal"
              value={f.amount}
              onChange={(e) => set("amount", e.target.value)}
              error={errors.amountPaise ?? errors.amount}
            />{" "}
            {/* prettier-ignore */}
            <Input label="Note" value={f.note} onChange={(e) => set("note", e.target.value)} error={errors.note} />
          </>
        ) : (
          <>
            <Input
              label="Date"
              type="date"
              value={f.date}
              onChange={(e) => set("date", e.target.value)}
              error={errors.date}
            />
            {f.type === "leave" && (
              <label className="flex items-center gap-2 self-end pb-2 text-sm">
                <input
                  type="checkbox"
                  checked={f.paperLate}
                  onChange={(e) => set("paperLate", e.target.checked)}
                />
                Signed paper came late / not received (1 extra day is cut)
              </label>
            )}
          </>
        )}
      </div>
      {f.type === "advance" && (
        <p className="mt-2 text-xs text-ink-muted">
          Advances are given by an expense voucher. Here you only decide how
          much to take back this month; it cannot be more than the advance still
          outstanding. What you do not take stays for a later month.
        </p>
      )}
      {f.type === "missed_punch_ok" && (
        <p className="mt-2 text-xs text-ink-muted">
          Use this only when the Principal-signed application for the missing
          IN/OUT has been received.
        </p>
      )}
      {formError && (
        <p role="alert" className="mt-3 text-sm text-danger">
          {formError}
        </p>
      )}
      <Button className="mt-3" loading={save.isPending} onClick={submit}>
        Add entry
      </Button>
    </Card>
  );
}

function ClOpening({ month, employees, canWrite }) {
  const { notify } = useToast();
  const qc = useQueryClient();
  const session = sessionOfMonth(month);
  const [employeeId, setEmployeeId] = useState("");
  const [days, setDays] = useState("");
  const [error, setError] = useState("");
  const q = useQuery({
    queryKey: ["payroll-cl-opening", session],
    queryFn: () => api(`/api/payroll/cl-opening?session=${session}`),
  });
  const save = useMutation({
    mutationFn: () =>
      api(`/api/payroll/cl-opening/${employeeId}?session=${session}`, {
        method: "PUT",
        body: { days: Number(days) },
      }),
    onSuccess: () => {
      notify("Opening CL saved.", "success");
      setDays("");
      setError("");
      qc.invalidateQueries({ queryKey: ["payroll-cl-opening", session] });
      qc.invalidateQueries({ queryKey: ["payroll-review"] });
    },
    onError: (e) => setError(e.message),
  });
  function submit() {
    if (!employeeId) return setError("Choose the employee");
    if (!/^\d{1,2}$/.test(days.trim()))
      return setError("Enter whole days, like 3");
    setError("");
    save.mutate();
  }
  const name = (id) => employees.find((e) => e.id === id)?.name ?? "(removed)";
  return (
    <Card title={`Casual leave (CL) at the start of ${session}`}>
      <p className="mb-3 text-xs text-ink-muted">
        Everyone gets 1 CL a month from April. Type a number here only for CL a
        person already had when the session started.
      </p>
      {q.isLoading ? (
        <Spinner />
      ) : q.isError ? (
        <ErrorState message={q.error.message} onRetry={q.refetch} />
      ) : q.data.openings.length === 0 ? (
        <p className="mb-3 text-sm text-ink-muted">
          No opening balances typed.
        </p>
      ) : (
        <ul className="mb-3 text-sm">
          {q.data.openings.map((o) => (
            <li key={o.employeeId}>
              {name(o.employeeId)}: {o.openingDays} day(s)
            </li>
          ))}
        </ul>
      )}
      {canWrite && (
        <div className="flex flex-wrap items-end gap-3">
          <Select
            label="Employee (CL)"
            value={employeeId}
            onChange={(e) => setEmployeeId(e.target.value)}
            options={[{ value: "", label: "Choose..." }].concat(employees.map((e) => ({ value: e.id, label: `${e.name} (${e.empCode})` })))} // prettier-ignore
          />
          <Input
            label="Opening CL (days)"
            inputMode="numeric"
            value={days}
            onChange={(e) => setDays(e.target.value)}
          />
          <Button variant="secondary" loading={save.isPending} onClick={submit}>
            Save opening CL
          </Button>
        </div>
      )}
      {error && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {error}
        </p>
      )}
    </Card>
  );
}

/** Approved leave, forgiven punches, advances and extras for one month. Admin and Accountant type; Principal looks. */
export function PayrollEntries({ month }) {
  const { canDo } = useAuth();
  const canWrite = canDo("payroll.write");
  const { notify } = useToast();
  const qc = useQueryClient();
  const [removing, setRemoving] = useState(null);
  const q = useQuery({
    queryKey: ["payroll-entries", month],
    queryFn: () => api(`/api/payroll/entries?month=${month}`),
  });
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["payroll-entries", month] });
    qc.invalidateQueries({ queryKey: ["payroll-review", month] });
  };
  const remove = useMutation({
    mutationFn: (id) => api(`/api/payroll/entries/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      notify("Entry removed.", "success");
      setRemoving(null);
      refresh();
    },
    onError: (e) => {
      notify(e.message, "error");
      setRemoving(null);
    },
  });
  if (q.isLoading) return <Spinner />;
  if (q.isError)
    return <ErrorState message={q.error.message} onRetry={q.refetch} />;
  const d = q.data;
  return (
    <div className="flex flex-col gap-4">
      {d.locked && (
        <p role="alert" className="text-sm text-danger">
          This month is finalised, so entries cannot be changed.
        </p>
      )}
      {canWrite && !d.locked && (
        <EntryForm month={month} employees={d.employees} onSaved={refresh} />
      )}
      <Card title="Entries this month">
        {d.entries.length === 0 ? (
          <EmptyState
            title="No entries yet"
            description="Approved leave, advances and extras for this month will be listed here."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs uppercase tracking-wide text-ink-muted">
                <tr>
                  {["Employee", "Type", "Date", "Amount", "Note", ""].map(
                    (h) => (
                      <th key={h} scope="col" className="px-3 py-2 font-medium">
                        {h}
                      </th>
                    ),
                  )}
                </tr>
              </thead>
              <tbody>
                {d.entries.map((x) => (
                  <tr key={x.id} className="border-t border-line">
                    <td className="px-3 py-2">
                      {x.employeeName} ({x.empCode})
                    </td>
                    <td className="px-3 py-2">
                      {TYPE_LABEL[x.type]}
                      {x.paperLate ? " (paper late)" : ""}
                    </td>
                    <td className="px-3 py-2">{dateText(x.date)}</td>
                    <td className="px-3 py-2">
                      {x.amountPaise ? formatINR(x.amountPaise) : "-"}
                    </td>
                    <td className="px-3 py-2">{x.note || "-"}</td>
                    <td className="px-3 py-2">
                      {canWrite && !d.locked && (
                        <Button
                          variant="secondary"
                          aria-label={`Remove ${x.employeeName} ${TYPE_LABEL[x.type]}`}
                          onClick={() => setRemoving(x)}
                        >
                          Remove
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <ClOpening month={month} employees={d.employees} canWrite={canWrite} />
      <ConfirmDialog
        open={!!removing}
        title="Remove this entry?"
        description={
          removing
            ? `${removing.employeeName}: ${TYPE_LABEL[removing.type]}. The removal is recorded in the audit log.`
            : ""
        }
        confirmLabel="Remove"
        tone="danger"
        loading={remove.isPending}
        onCancel={() => setRemoving(null)}
        onConfirm={() => remove.mutate(removing.id)}
      />
    </div>
  );
}
