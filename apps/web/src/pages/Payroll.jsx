import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { EMPLOYEE_GROUPS, EMPLOYEE_GROUP_LABEL } from "@erp/shared";
import { api } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { todayInput } from "../lib/rupees";
import { PayrollEntries } from "./PayrollEntries";
import { PayrollReview } from "./PayrollReview";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Input,
  Spinner,
  useToast,
} from "../components/ui";
import { dateTimeText } from "../lib/dates";

const TIMING_FIELDS = [
  { key: "reportTime", label: "Reporting time", type: "time" },
  { key: "lcGraceMinutes", label: "LC grace (min)", type: "number" },
  { key: "halfDayLateMinutes", label: "Half Day if later than (min)", type: "number" }, // prettier-ignore
  { key: "leaveTime", label: "Leaving time", type: "time" },
];
const dateTime = (d) => dateTimeText(d);

/** One list of dates (holidays, relaxation days...). `extra` is the name/note field of each line. */
function DateList({
  title,
  hint,
  extra,
  extraLabel,
  rows,
  onChange,
  errors,
  listKey,
  disabled,
}) {
  return (
    <Card title={title}>
      <p className="mb-3 text-xs text-ink-muted">{hint}</p>
      {rows.length === 0 && (
        <p className="mb-3 text-sm text-ink-muted">None added.</p>
      )}
      <div className="flex flex-col gap-3">
        {rows.map((r, i) => (
          <div key={i} className="flex flex-wrap items-end gap-3">
            <Input
              label="Date"
              type="date"
              value={r.date}
              disabled={disabled}
              onChange={(e) => onChange(rows.map((x, j) => (j === i ? { ...x, date: e.target.value } : x)))} // prettier-ignore
              error={errors[`${listKey}.${i}.date`]}
            />
            <Input
              label={extraLabel}
              value={r[extra]}
              disabled={disabled}
              onChange={(e) => onChange(rows.map((x, j) => (j === i ? { ...x, [extra]: e.target.value } : x)))} // prettier-ignore
              error={errors[`${listKey}.${i}.${extra}`]}
            />
            {!disabled && (
              <Button
                variant="secondary"
                onClick={() => onChange(rows.filter((_, j) => j !== i))}
              >
                Remove
              </Button>
            )}
          </div>
        ))}
      </div>
      {!disabled && (
        <Button
          variant="secondary"
          className="mt-3"
          onClick={() => onChange([...rows, { date: "", [extra]: "" }])}
        >
          Add {title.toLowerCase().replace(/s$/, "")}
        </Button>
      )}
    </Card>
  );
}

function SettingsTab({ month, canWrite }) {
  const { notify } = useToast();
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: ["payroll-settings", month],
    queryFn: () => api(`/api/payroll/settings?month=${month}`),
  });
  const [draft, setDraft] = useState(null);
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState("");
  // The draft is the person's unsaved typing; until they type, show what the server sent.
  const data = query.data;
  const view = draft ?? (data && { timings: data.timings, holidays: data.holidays, relaxationDays: data.relaxationDays, missedPunchRelaxationDays: data.missedPunchRelaxationDays }); // prettier-ignore
  const edit = (patch) => setDraft({ ...view, ...patch });

  const save = useMutation({
    mutationFn: () =>
      api(`/api/payroll/settings/${month}`, {
        method: "PUT",
        body: {
          timings: Object.fromEntries(
            EMPLOYEE_GROUPS.map((g) => [
              g,
              {
                ...view.timings[g],
                lcGraceMinutes: Number(view.timings[g].lcGraceMinutes),
                halfDayLateMinutes: Number(view.timings[g].halfDayLateMinutes),
              },
            ]),
          ),
          holidays: view.holidays,
          relaxationDays: view.relaxationDays,
          missedPunchRelaxationDays: view.missedPunchRelaxationDays,
        },
      }),
    onSuccess: () => {
      setDraft(null);
      setErrors({});
      setFormError("");
      qc.invalidateQueries({ queryKey: ["payroll-settings", month] });
      notify("Settings saved.", "success");
    },
    onError: (e) => {
      setErrors(e.fields ?? {});
      setFormError(e.message);
    },
  });

  if (query.isLoading) return <Spinner />;
  if (query.isError)
    return <ErrorState message={query.error.message} onRetry={query.refetch} />;
  const sourceNote = {
    saved: "Saved for this month.",
    previous:
      "Not saved for this month yet. Timings are copied from the last saved month; holidays are empty. Check and save.",
    default:
      "Not saved for this month yet. Showing the standard timings. Check and save.",
  }[data.source];
  const setTiming = (g, k, v) => edit({ timings: { ...view.timings, [g]: { ...view.timings[g], [k]: v } } }); // prettier-ignore

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-ink-muted">
        {sourceNote}
        {data.updatedAt &&
          ` Last saved ${dateTime(data.updatedAt)}${data.updatedByName ? ` by ${data.updatedByName}` : ""}.`}
      </p>
      <Card title="Timings by group">
        <div className="flex flex-col gap-5">
          {EMPLOYEE_GROUPS.map((g) => (
            <div key={g}>
              <h3 className="mb-2 text-sm font-semibold text-ink">
                {EMPLOYEE_GROUP_LABEL[g]}
              </h3>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {TIMING_FIELDS.map((f) => (
                  <Input
                    key={f.key}
                    label={`${EMPLOYEE_GROUP_LABEL[g]}: ${f.label}`}
                    type={f.type}
                    value={view.timings[g][f.key]}
                    disabled={!canWrite}
                    onChange={(e) => setTiming(g, f.key, e.target.value)}
                    error={errors[`timings.${g}.${f.key}`]}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
      </Card>
      <DateList
        title="Holidays"
        hint="Paid for everyone. Each holiday needs a name."
        extra="name"
        extraLabel="Holiday name"
        listKey="holidays"
        rows={view.holidays}
        errors={errors}
        disabled={!canWrite}
        onChange={(holidays) => edit({ holidays })}
      />
      <DateList
        title="Relaxation days"
        hint="Late coming (LC) is not counted on these days."
        extra="note"
        extraLabel="Note"
        listKey="relaxationDays"
        rows={view.relaxationDays}
        errors={errors}
        disabled={!canWrite}
        onChange={(relaxationDays) => edit({ relaxationDays })}
      />
      <DateList
        title="Missed-punch relaxation days"
        hint="A missing IN or OUT is not treated as Half Day on these days."
        extra="note"
        extraLabel="Note"
        listKey="missedPunchRelaxationDays"
        rows={view.missedPunchRelaxationDays}
        errors={errors}
        disabled={!canWrite}
        onChange={(missedPunchRelaxationDays) =>
          edit({ missedPunchRelaxationDays })
        }
      />
      {formError && (
        <p role="alert" className="text-sm text-danger">
          {formError}
        </p>
      )}
      {canWrite && (
        <div>
          <Button loading={save.isPending} onClick={() => save.mutate()}>
            Save settings
          </Button>
        </div>
      )}
    </div>
  );
}

function AttendanceTab({ month, canWrite }) {
  const { notify } = useToast();
  const qc = useQueryClient();
  const input = useRef(null);
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState("");
  const saved = useQuery({
    queryKey: ["payroll-attendance", month],
    queryFn: () => api(`/api/payroll/attendance?month=${month}`),
  });
  const url = (commit) =>
    `/api/payroll/attendance?month=${month}&commit=${commit}&fileName=${encodeURIComponent(file?.name ?? "")}`;
  const check = useMutation({
    meta: { sync: false }, // a preview only reads; it must not refresh the app
    mutationFn: (f) =>
      api(`/api/payroll/attendance?month=${month}&commit=false`, {
        method: "POST",
        file: f,
      }),
    onSuccess: (r) => {
      setPreview(r);
      setError("");
    },
    onError: (e) => {
      setPreview(null);
      setError(e.message);
    },
  });
  const commit = useMutation({
    mutationFn: () => api(url(true), { method: "POST", file }),
    onSuccess: (r) => {
      notify(
        r.unchanged ? "Same file, nothing changed." : "Attendance saved.",
        "success",
      );
      setPreview(null);
      setFile(null);
      if (input.current) input.current.value = "";
      qc.invalidateQueries({ queryKey: ["payroll-attendance", month] });
    },
    onError: (e) => setError(e.message),
  });
  function pick(e) {
    const f = e.target.files?.[0];
    setFile(f ?? null);
    setPreview(null);
    setError("");
    if (f) check.mutate(f);
  }

  const s = saved.data;
  return (
    <div className="flex flex-col gap-4">
      <Card title="Saved attendance">
        {saved.isLoading ? (
          <Spinner />
        ) : saved.isError ? (
          <ErrorState message={saved.error.message} onRetry={saved.refetch} />
        ) : !s.saved ? (
          <EmptyState title="No attendance uploaded for this month" description={canWrite ? "Upload the e-Time Office monthly PDF below." : "The Admin has not uploaded it yet."} /> // prettier-ignore
        ) : (
          <div className="flex flex-col gap-1 text-sm">
            <p>
              <strong>{s.employees.length}</strong> employees from{" "}
              <strong>{s.fileName || "uploaded file"}</strong>
              {s.finalized && (
                <>
                  {" "}
                  <Badge tone="success">Finalised</Badge>
                </>
              )}
            </p>
            <p className="text-ink-muted">
              Uploaded {dateTime(s.uploadedAt)}
              {s.uploadedByName ? ` by ${s.uploadedByName}` : ""}
            </p>
          </div>
        )}
      </Card>

      {canWrite && (
        <Card title="Upload e-Time Office PDF">
          <p className="mb-3 text-xs text-ink-muted">
            Choose the monthly PDF. It is checked first and nothing is saved
            until you press Save.
          </p>
          <input
            ref={input}
            type="file"
            accept="application/pdf,.pdf"
            aria-label="e-Time Office PDF"
            onChange={pick}
            className="text-sm"
          />
          {check.isPending && <Spinner label="Reading the PDF" />}
          {error && (
            <p role="alert" className="mt-3 text-sm text-danger">
              {error}
            </p>
          )}
        </Card>
      )}

      {preview && (
        <Card title={`Preview: ${preview.rows.length} employees`}>
          {preview.problems.length > 0 && (
            <div
              role="alert"
              className="mb-3 rounded-md border border-danger/40 p-3 text-sm text-danger"
            >
              <p className="font-medium">Fix these before saving:</p>
              <ul className="list-disc pl-5">
                {preview.problems.map((p, i) => (
                  <li key={i}>{p}</li>
                ))}
              </ul>
            </div>
          )}
          {preview.locked && (
            <p role="alert" className="mb-3 text-sm text-danger">
              This month is finalised, so attendance cannot be replaced.
            </p>
          )}
          {preview.alreadySaved && !preview.locked && (
            <p className="mb-3 text-sm text-ink-muted">
              {preview.sameFile
                ? "This is the same file that is already saved."
                : "Attendance is already saved for this month. Saving will replace it."}
            </p>
          )}
          {preview.notInFile.length > 0 && (
            <p className="mb-3 text-sm text-ink-muted">
              Active employees not in this file:{" "}
              {preview.notInFile
                .map((n) => `${n.name} (${n.empCode})`)
                .join(", ")}
            </p>
          )}
          <div className="glass overflow-x-auto rounded-lg shadow-card">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase tracking-wide text-ink-muted">
                <tr>
                  {[
                    "Code",
                    "Name in PDF",
                    "Matched to",
                    "Group",
                    "Present",
                    "Days with punches",
                    "Notes",
                  ].map((h) => (
                    <th key={h} scope="col" className="px-3 py-2 font-medium">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {preview.rows.map((r) => (
                  <tr key={r.empCode} className="border-t border-line">
                    <td className="px-3 py-2">{r.empCode}</td>
                    <td className="px-3 py-2">{r.name}</td>
                    <td className="px-3 py-2">
                      {r.match ? (
                        r.match.name
                      ) : (
                        <Badge tone="danger">
                          {r.matchProblem === "AMBIGUOUS"
                            ? "Duplicate code"
                            : "Not found"}
                        </Badge>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      {r.match ? EMPLOYEE_GROUP_LABEL[r.match.group] : "-"}
                    </td>
                    <td className="px-3 py-2">{r.header?.present ?? "-"}</td>
                    <td className="px-3 py-2">{r.punchedDays}</td>
                    <td className="px-3 py-2 text-xs text-ink-muted">
                      {r.warnings.join(" ")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-4">
            <Button
              loading={commit.isPending}
              disabled={!preview.canCommit || preview.locked}
              onClick={() => commit.mutate()}
            >
              {preview.alreadySaved
                ? "Replace saved attendance"
                : "Save attendance"}
            </Button>
          </div>
        </Card>
      )}
    </div>
  );
}

/** Staff & Payroll, part 1: monthly settings and the e-Time attendance upload. */
export function Payroll() {
  const { canDo } = useAuth();
  const canWrite = canDo("payroll.write");
  const [month, setMonth] = useState(todayInput().slice(0, 7));
  const [tab, setTab] = useState("settings");
  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-2xl font-semibold text-ink">Staff & Payroll</h1>
        <p className="text-sm text-ink-muted">
          Set the month's timings and holidays, upload the e-Time Office
          attendance PDF, then review the pay.
          {!canWrite && " You can look only."}
        </p>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <Input
          label="Month"
          type="month"
          value={month}
          onChange={(e) => e.target.value && setMonth(e.target.value)}
        />
        <div role="tablist" className="flex gap-2">
          {[
            ["settings", "Monthly settings"],
            ["attendance", "Attendance"],
            ["entries", "Leave & extras"],
            ["review", "Review"],
          ].map(([k, l]) => (
            <Button
              key={k}
              role="tab"
              aria-selected={tab === k}
              variant={tab === k ? "primary" : "secondary"}
              onClick={() => setTab(k)}
            >
              {l}
            </Button>
          ))}
        </div>
      </div>
      {tab === "settings" && (
        <SettingsTab key={month} month={month} canWrite={canWrite} />
      )}
      {tab === "attendance" && (
        <AttendanceTab key={month} month={month} canWrite={canWrite} />
      )}
      {tab === "entries" && <PayrollEntries key={month} month={month} />}
      {tab === "review" && <PayrollReview key={month} month={month} />}
    </div>
  );
}
