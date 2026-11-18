import { useQuery } from "@tanstack/react-query";
import {
  Bus,
  Download,
  History,
  Layers,
  Receipt,
  Upload,
  Users,
} from "lucide-react";
import { Link } from "react-router-dom";
import { api } from "../api/client";
import { Badge, Table, useToast } from "../components/ui";
import { errorText } from "../lib/rupees";

const IMPORTS = [
  {
    to: "/data-import/students",
    title: "Import Students",
    Icon: Users,
    body: "Upload the school Excel sheet with the student list. Fees for the year are posted automatically for each new student.",
    template: {
      url: "/api/students/import-template",
      file: "student-import-template.xlsx",
    },
  },
  {
    to: "/data-import/old-fees",
    title: "Import Old Fees",
    Icon: Layers,
    body: "Upload what each student still owed before this system started (old school fees and old transport fees). Students must be imported first.",
    template: {
      url: "/api/old-dues/template",
      file: "old-fees-import-template.xlsx",
    },
  },
  {
    to: "/data-import/receipts/school",
    title: "Import School Receipts",
    Icon: Receipt,
    body: "Bring in the receipts already given on paper or in Excel, so the records are complete. Your own receipt sheet works as it is.",
  },
  {
    to: "/data-import/receipts/transport",
    title: "Import Transport Receipts",
    Icon: Bus,
    body: "Bring in the bus-fee receipts already given on paper or in Excel. Your own receipt sheet works as it is.",
  },
];

const TYPE = {
  student_import: { label: "Students", Icon: Users },
  old_dues_import: { label: "Old Fees", Icon: Layers },
  receipt_import: { label: "Receipts", Icon: Receipt },
};

const when = (d) =>
  new Date(d).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

/** Records saved: new students (and updated ones) for a student import, charges for old fees. */
const records = (r) =>
  r.entity === "student_import"
    ? (r.newValue?.created ?? 0)
    : r.entity === "receipt_import"
      ? (r.newValue?.created ?? 0)
      : (r.newValue?.charges ?? 0);
const detail = (r) => {
  const v = r.newValue ?? {};
  if (r.entity === "student_import")
    return `${v.updated ?? 0} updated, ${v.skipped ?? 0} skipped of ${v.rowsInFile ?? 0} rows`;
  if (r.entity === "receipt_import")
    return `${v.kind === "transport" ? "Transport" : "School"}: ${v.skipped ?? 0} already imported, ${v.rowErrors ?? 0} problems`;
  return `${v.skipped ?? 0} skipped${v.fy ? `, session ${v.fy}` : ""}`;
};

function ImportCard({ item }) {
  const { notify } = useToast();
  async function download() {
    try {
      const blob = await api(item.template.url, { blob: true });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = item.template.file;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      notify(errorText(e), "error");
    }
  }
  return (
    <section className="glass flex flex-col gap-3 rounded-2xl p-5 shadow-card">
      <div className="flex items-center gap-3">
        <span
          aria-hidden="true"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-brand ring-1 ring-blue-100"
        >
          <item.Icon size={20} />
        </span>
        <h2 className="flex-1 text-base font-semibold text-ink">
          {item.title}
        </h2>
        {item.soon && (
          <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600 ring-1 ring-slate-200">
            Soon
          </span>
        )}
      </div>
      <p className="text-sm text-ink-muted">{item.body}</p>
      {!item.soon && (
        <div className="mt-auto flex flex-wrap items-center gap-3">
          <Link
            to={item.to}
            className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-brand px-4 text-sm font-medium text-white transition hover:bg-brand-dark"
          >
            <Upload size={16} />
            Open Import
          </Link>
          {item.template && (
            <button
              type="button"
              onClick={() => void download()}
              className="inline-flex min-h-10 items-center gap-2 rounded-xl px-2 text-sm font-medium text-brand transition hover:bg-blue-50"
            >
              <Download size={16} />
              Download Sample
            </button>
          )}
        </div>
      )}
    </section>
  );
}

function RecentImports() {
  const q = useQuery({
    queryKey: ["recent-imports"],
    queryFn: () =>
      api(
        "/api/audit-log?entity=student_import,old_dues_import,receipt_import&pageSize=10",
      ),
  });
  const columns = [
    { key: "at", header: "Date & time", render: (r) => when(r.at) },
    {
      key: "type",
      header: "Import type",
      render: (r) => {
        const t = TYPE[r.entity];
        return (
          <span className="inline-flex items-center gap-2">
            <t.Icon size={16} className="text-brand" />
            {t.label}
          </span>
        );
      },
    },
    { key: "n", header: "Records", align: "right", render: (r) => records(r) },
    { key: "d", header: "Details", render: detail },
    {
      key: "s",
      header: "Status",
      render: () => <Badge tone="success">Completed</Badge>,
    },
    { key: "by", header: "Imported by", render: (r) => r.userName ?? "System" },
  ];
  return (
    <section className="glass rounded-2xl p-5 shadow-card">
      <header className="mb-4 flex items-start gap-3">
        <History size={24} className="mt-0.5 text-ink" />
        <div>
          <h2 className="text-lg font-semibold text-ink">Recent Imports</h2>
          <p className="text-sm text-ink-muted">
            History of student and fee imports.
          </p>
        </div>
      </header>
      <Table
        columns={columns}
        rows={q.data?.rows}
        rowKey={(r) => r.id}
        loading={q.isPending}
        error={q.isError ? errorText(q.error) : undefined}
        onRetry={() => void q.refetch()}
        emptyTitle="No imports yet"
        emptyDescription="Imports you complete will be listed here."
      />
    </section>
  );
}

/** Admin: the two imports are separate jobs, each with its own page; below them, what was imported. */
export function DataImport() {
  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-2xl font-semibold text-ink">Data Import</h1>
        <p className="text-sm text-ink-muted">
          Import students and historical fee data from Excel to set up or update
          your school records.
        </p>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {IMPORTS.map((i) => (
          <ImportCard key={i.title} item={i} />
        ))}
      </div>
      <RecentImports />
    </div>
  );
}
