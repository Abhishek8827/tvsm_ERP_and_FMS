import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  Download,
  FileSpreadsheet,
  History,
  Upload,
  Users,
  Layers,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import { Badge, Table, useToast } from '../components/ui';
import { errorText } from '../lib/rupees';

const IMPORTS = [
  {
    to: '/data-import/students',
    title: 'Import Students',
    tag: 'Step 1',
    Icon: Users,
    body: 'Upload the school Excel sheet with the student list. Fees for the year are posted automatically for each new student.',
    template: { url: '/api/students/import-template', file: 'student-import-template.xlsx' },
  },
  {
    to: '/data-import/old-fees',
    title: 'Import Old Fees',
    tag: 'Step 2',
    Icon: Layers,
    body: 'Upload what each student still owed before this system started (old school fees and old transport fees). Students must be imported first.',
    template: { url: '/api/old-dues/template', file: 'old-fees-import-template.xlsx' },
  },
];

const TYPE = {
  student_import: { label: 'Students', Icon: Users },
  old_dues_import: { label: 'Old Fees', Icon: Layers },
};

const when = (d) =>
  new Date(d).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });

/** Records saved: new students (and updated ones) for a student import, charges for old fees. */
const records = (r) =>
  r.entity === 'student_import' ? (r.newValue?.created ?? 0) : (r.newValue?.charges ?? 0);
const detail = (r) => {
  const v = r.newValue ?? {};
  if (r.entity === 'student_import')
    return `${v.updated ?? 0} updated, ${v.skipped ?? 0} skipped of ${v.rowsInFile ?? 0} rows`;
  return `${v.skipped ?? 0} skipped${v.fy ? `, session ${v.fy}` : ''}`;
};

function ImportCard({ item }) {
  const { notify } = useToast();
  async function download() {
    try {
      const blob = await api(item.template.url, { blob: true });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = item.template.file;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      notify(errorText(e), 'error');
    }
  }
  return (
    <section className="glass flex flex-col gap-5 rounded-2xl p-5 shadow-card sm:flex-row">
      <div
        aria-hidden="true"
        className="flex shrink-0 items-center justify-center gap-3 rounded-xl bg-blue-50 px-6 py-8 text-brand sm:w-44"
      >
        <FileSpreadsheet size={40} strokeWidth={1.6} className="text-green-600" />
        <ArrowRight size={22} />
        <item.Icon size={40} strokeWidth={1.6} />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <h2 className="flex items-center gap-2 text-lg font-semibold text-ink">
          <item.Icon size={22} className="text-brand" />
          {item.title}
        </h2>
        <span className="w-fit rounded-full bg-blue-50 px-3 py-0.5 text-xs font-semibold text-brand-dark ring-1 ring-blue-100">
          {item.tag}
        </span>
        <p className="text-sm text-ink-muted">{item.body}</p>
        <div className="mt-auto flex flex-wrap items-center gap-3">
          <Link
            to={item.to}
            className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-brand px-4 text-sm font-medium text-white transition hover:bg-brand-dark"
          >
            <Upload size={16} />
            Open Import
          </Link>
          <button
            type="button"
            onClick={() => void download()}
            className="inline-flex min-h-10 items-center gap-2 rounded-xl px-2 text-sm font-medium text-brand transition hover:bg-blue-50"
          >
            <Download size={16} />
            Download Sample
          </button>
        </div>
      </div>
    </section>
  );
}

function RecentImports() {
  const q = useQuery({
    queryKey: ['recent-imports'],
    queryFn: () => api('/api/audit-log?entity=student_import,old_dues_import&pageSize=10'),
  });
  const columns = [
    { key: 'at', header: 'Date & time', render: (r) => when(r.at) },
    {
      key: 'type',
      header: 'Import type',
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
    { key: 'n', header: 'Records', align: 'right', render: (r) => records(r) },
    { key: 'd', header: 'Details', render: detail },
    { key: 's', header: 'Status', render: () => <Badge tone="success">Completed</Badge> },
    { key: 'by', header: 'Imported by', render: (r) => r.userName ?? 'System' },
  ];
  return (
    <section className="glass rounded-2xl p-5 shadow-card">
      <header className="mb-4 flex items-start gap-3">
        <History size={24} className="mt-0.5 text-ink" />
        <div>
          <h2 className="text-lg font-semibold text-ink">Recent Imports</h2>
          <p className="text-sm text-ink-muted">History of student and fee imports.</p>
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
          Import students and historical fee data from Excel to set up or update your school
          records.
        </p>
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        {IMPORTS.map((i) => (
          <ImportCard key={i.to} item={i} />
        ))}
      </div>
      <RecentImports />
    </div>
  );
}
