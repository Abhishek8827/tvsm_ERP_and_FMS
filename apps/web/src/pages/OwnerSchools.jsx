import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2 } from "lucide-react";
import { useState } from "react";
import { api } from "../api/client";
import {
  Badge,
  Button,
  Dialog,
  ErrorState,
  Input,
  PageHeader,
  Spinner,
  Table,
  useToast,
} from "../components/ui";
import { dateText, dateTimeText } from "../lib/dates";
import { errorText } from "../lib/rupees";

const pwError = (p) => (p.length < 8 ? "At least 8 characters" : undefined);
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

const ACTION_TEXT = {
  create_school: "School created",
  suspend_school: "School switched off",
  reactivate_school: "School switched on",
  reset_admin: "Admin password reset",
};

/** The Owner's one page: every school, add a school, switch one off or on, reset an Admin's password. */
export function OwnerSchools() {
  const [dialog, setDialog] = useState(null); // { type: 'add' | 'off' | 'reset', school? }
  const { notify } = useToast();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["owner-schools"],
    queryFn: () => api("/api/owner/schools"),
  });
  const log = useQuery({
    queryKey: ["owner-audit"],
    queryFn: () => api("/api/owner/audit"),
  });
  const on = useMutation({
    mutationFn: (s) =>
      api(`/api/owner/schools/${s.tenantId}/status`, {
        method: "PATCH",
        body: { status: "active" },
      }),
    onSuccess: () => notify("School switched on.", "success"),
    onError: (e) => notify(errorText(e), "error"),
  });
  const done = (msg) => {
    setDialog(null);
    notify(msg, "success");
    void qc.invalidateQueries({ queryKey: ["owner-schools"] });
    void qc.invalidateQueries({ queryKey: ["owner-audit"] });
  };

  const columns = [
    {
      key: "name",
      header: "School",
      render: (s) => (
        <div>
          <p className="font-medium text-ink">{s.name}</p>
          {s.status === "suspended" && s.suspendedReason && (
            <p className="text-xs text-ink-muted">Reason: {s.suspendedReason}</p>
          )}
        </div>
      ),
    },
    { key: "schoolId", header: "School ID", render: (s) => s.schoolId },
    {
      key: "status",
      header: "Status",
      render: (s) => (
        <Badge tone={s.status === "active" ? "success" : "danger"}>
          {s.status === "active" ? "Active" : "Switched off"}
        </Badge>
      ),
    },
    { key: "students", header: "Students", align: "right", render: (s) => s.studentCount },
    { key: "users", header: "Users", align: "right", render: (s) => s.userCount },
    {
      key: "last",
      header: "Last sign-in",
      render: (s) => (s.lastLoginAt ? dateTimeText(s.lastLoginAt) : "Never"),
    },
    {
      key: "created",
      header: "Created",
      render: (s) => (s.createdAt ? dateText(s.createdAt) : "-"),
    },
    {
      key: "actions",
      header: "Actions",
      render: (s) => (
        <div className="flex flex-wrap justify-end gap-2">
          <Button
            variant="secondary"
            className="!min-h-8 !px-3 text-xs"
            onClick={() => setDialog({ type: "reset", school: s })}
          >
            Reset Admin password
          </Button>
          {s.status === "active" ? (
            <Button
              variant="danger"
              className="!min-h-8 !px-3 text-xs"
              onClick={() => setDialog({ type: "off", school: s })}
            >
              Switch off
            </Button>
          ) : (
            <Button
              className="!min-h-8 !px-3 text-xs"
              loading={on.isPending && on.variables?.tenantId === s.tenantId}
              onClick={() =>
                on.mutate(s, {
                  onSuccess: () => {
                    void qc.invalidateQueries({ queryKey: ["owner-schools"] });
                    void qc.invalidateQueries({ queryKey: ["owner-audit"] });
                  },
                })
              }
            >
              Switch on
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Schools"
        icon={<Building2 size={24} className="text-brand" aria-hidden="true" />}
        actions={<Button onClick={() => setDialog({ type: "add" })}>Add school</Button>}
      >
        Every school using Aksoftect ERP. You see counts only, never a school's fees, students or salaries.
      </PageHeader>
      <Table
        columns={columns}
        rows={q.data?.rows}
        rowKey={(s) => s.tenantId}
        loading={q.isPending}
        error={q.isError ? errorText(q.error) : undefined}
        onRetry={() => void q.refetch()}
        emptyTitle="No schools yet"
        emptyDescription="Add the first school and give it its Admin login."
      />

      <section aria-label="Recent Owner activity" className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold text-ink">Recent activity</h2>
        {log.isPending && <Spinner label="Loading activity" />}
        {log.isError && <ErrorState message={errorText(log.error)} onRetry={() => void log.refetch()} />}
        {log.data && log.data.rows.length === 0 && (
          <p className="text-sm text-ink-muted">Nothing yet.</p>
        )}
        {log.data && log.data.rows.length > 0 && (
          <ul className="divide-y divide-line rounded-lg border border-line bg-white text-sm">
            {log.data.rows.map((r) => (
              <li key={`${r.at}-${r.action}-${r.targetTenantId}`} className="flex flex-wrap justify-between gap-2 px-4 py-2">
                <span>
                  {ACTION_TEXT[r.action] ?? r.action}
                  {r.detail?.name ? `: ${r.detail.name}` : r.targetTenantId ? `: ${r.targetTenantId}` : ""}
                  {r.detail?.reason ? ` (${r.detail.reason})` : ""}
                </span>
                <span className="text-ink-muted">
                  {r.actorName} · {dateTimeText(r.at)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {dialog?.type === "add" && (
        <AddSchoolDialog onClose={() => setDialog(null)} onDone={done} />
      )}
      {dialog?.type === "off" && (
        <SwitchOffDialog school={dialog.school} onClose={() => setDialog(null)} onDone={done} />
      )}
      {dialog?.type === "reset" && (
        <ResetAdminDialog school={dialog.school} onClose={() => setDialog(null)} onDone={done} />
      )}
    </div>
  );
}

function Footer({ onClose, pending, ready, onSave, label, danger }) {
  return (
    <>
      <Button variant="secondary" onClick={onClose} disabled={pending}>
        Cancel
      </Button>
      <Button variant={danger ? "danger" : "primary"} disabled={!ready} loading={pending} onClick={onSave}>
        {label}
      </Button>
    </>
  );
}

function AddSchoolDialog({ onClose, onDone }) {
  const { notify } = useToast();
  const [f, setF] = useState({ name: "", schoolId: "", adminName: "", adminEmail: "", password: "" });
  const [fields, setFields] = useState({});
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const save = useMutation({
    mutationFn: () => api("/api/owner/schools", { method: "POST", body: f }),
    onSuccess: () => onDone("School created. Give the School ID and the Admin login to the school."),
    onError: (e) => {
      setFields(e.fields ?? {});
      notify(errorText(e), "error");
    },
  });
  const idOk = /^[A-Za-z0-9]{4,20}$/.test(f.schoolId.trim());
  const ready =
    f.name.trim().length >= 2 &&
    idOk &&
    f.adminName.trim().length >= 2 &&
    EMAIL.test(f.adminEmail) &&
    !pwError(f.password);
  return (
    <Dialog
      open
      title="Add school"
      onClose={onClose}
      footer={<Footer onClose={onClose} pending={save.isPending} ready={ready} onSave={() => save.mutate()} label="Create school" />}
    >
      <div className="flex flex-col gap-3">
        <Input label="School name" value={f.name} error={fields.name} onChange={set("name")} />
        <Input
          label="School ID (affiliation number)"
          value={f.schoolId}
          error={fields.schoolId ?? (f.schoolId && !idOk ? "4 to 20 letters or digits" : undefined)}
          hint="Typed at sign-in with the email and password."
          onChange={set("schoolId")}
        />
        <Input label="Admin's name" value={f.adminName} error={fields.adminName} onChange={set("adminName")} />
        <Input
          label="Admin's email (used to sign in)"
          type="email"
          value={f.adminEmail}
          error={fields.adminEmail}
          onChange={set("adminEmail")}
        />
        <Input
          label="Admin's first password"
          type="password"
          autoComplete="new-password"
          value={f.password}
          hint="At least 8 characters. Tell it to the Admin; it cannot be seen again."
          error={f.password ? pwError(f.password) : undefined}
          onChange={set("password")}
        />
      </div>
    </Dialog>
  );
}

function SwitchOffDialog({ school, onClose, onDone }) {
  const { notify } = useToast();
  const [reason, setReason] = useState("");
  const save = useMutation({
    mutationFn: () =>
      api(`/api/owner/schools/${school.tenantId}/status`, {
        method: "PATCH",
        body: { status: "suspended", reason },
      }),
    onSuccess: () => onDone(`${school.name} is switched off.`),
    onError: (e) => notify(errorText(e), "error"),
  });
  return (
    <Dialog
      open
      title={`Switch off ${school.name}?`}
      onClose={onClose}
      footer={
        <Footer
          onClose={onClose}
          pending={save.isPending}
          ready={reason.trim().length >= 3}
          onSave={() => save.mutate()}
          label="Switch off"
          danger
        />
      }
    >
      <p className="mb-3 text-ink-muted">
        Nobody from this school can sign in until you switch it on again. Its data is kept.
      </p>
      <Input label="Why?" value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />
    </Dialog>
  );
}

function ResetAdminDialog({ school, onClose, onDone }) {
  const { notify } = useToast();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const save = useMutation({
    mutationFn: () =>
      api(`/api/owner/schools/${school.tenantId}/reset-admin`, {
        method: "POST",
        body: { email, password },
      }),
    onSuccess: () => onDone("Password reset. The Admin is signed out everywhere."),
    onError: (e) => notify(errorText(e), "error"),
  });
  return (
    <Dialog
      open
      title={`Reset Admin password: ${school.name}`}
      onClose={onClose}
      footer={
        <Footer
          onClose={onClose}
          pending={save.isPending}
          ready={EMAIL.test(email) && !pwError(password)}
          onSave={() => save.mutate()}
          label="Reset password"
        />
      }
    >
      <div className="flex flex-col gap-3">
        <Input label="Admin's email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        <Input
          label="New password"
          type="password"
          autoComplete="new-password"
          value={password}
          hint="At least 8 characters."
          error={password ? pwError(password) : undefined}
          onChange={(e) => setPassword(e.target.value)}
        />
      </div>
    </Dialog>
  );
}
