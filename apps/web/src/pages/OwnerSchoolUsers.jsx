import { passwordMin, passwordProblem } from "@erp/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Users } from "lucide-react";
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api } from "../api/client";
import {
  Badge,
  Button,
  Dialog,
  ErrorState,
  Input,
  PageHeader,
  Select,
  Spinner,
  Table,
  useToast,
} from "../components/ui";
import { dateTimeText } from "../lib/dates";
import { errorText } from "../lib/rupees";

const pwError = (role, p) => passwordProblem(role, p);
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const ROLE_OPTIONS = [
  { value: "admin", label: "Admin" },
  { value: "principal", label: "Principal" },
  { value: "cashier", label: "Cashier" },
];
const roleName = (r) => ROLE_OPTIONS.find((o) => o.value === r)?.label ?? r;

const OWNER_ACTION_TEXT = {
  create_school: "School created",
  suspend_school: "School switched off",
  reactivate_school: "School switched on",
  reset_admin: "Admin password reset",
  create_user: "User added",
  update_user: "User changed",
  reset_user_password: "Password reset",
  delete_user: "User deleted",
  separate_login: "Given a separate login",
};

/** Owner: one school's people. Logins and activity only, never the school's fees, students or salaries. */
export function OwnerSchoolUsers() {
  const { tenantId } = useParams();
  const { notify } = useToast();
  const qc = useQueryClient();
  const [dialog, setDialog] = useState(null); // { type: add|edit|reset|delete|activity, user? }
  const key = ["owner-school-users", tenantId];
  const base = `/api/owner/schools/${tenantId}`;
  const q = useQuery({ queryKey: key, queryFn: () => api(`${base}/users`) });
  const mine = useQuery({
    queryKey: ["owner-audit", tenantId],
    queryFn: () =>
      api(`/api/owner/audit?tenantId=${encodeURIComponent(tenantId)}`),
  });
  const toggle = useMutation({
    mutationFn: (u) =>
      api(`${base}/users/${u.id}`, {
        method: "PATCH",
        body: { isActive: !u.isActive },
      }),
    onSuccess: (_d, u) => {
      notify(
        u.isActive
          ? "Account switched off. The person is signed out."
          : "Account switched on.",
        "success",
      );
      void qc.invalidateQueries({ queryKey: key });
    },
    onError: (e) => notify(errorText(e), "error"),
  });
  const done = (msg) => {
    setDialog(null);
    notify(msg, "success");
    void qc.invalidateQueries({ queryKey: key });
    void qc.invalidateQueries({ queryKey: ["owner-audit", tenantId] });
  };

  const small = "!min-h-8 !px-3 text-xs";
  const columns = [
    {
      key: "name",
      header: "Name",
      render: (u) => (
        <div>
          <p className="font-medium text-ink">{u.name}</p>
          <p className="text-xs text-ink-muted">{u.email}</p>
        </div>
      ),
    },
    { key: "role", header: "Role", render: (u) => roleName(u.role) },
    {
      key: "status",
      header: "Status",
      render: (u) => (
        <Badge tone={u.isActive ? "success" : "danger"}>
          {u.isActive ? "Active" : "Switched off"}
        </Badge>
      ),
    },
    {
      key: "login",
      header: "Last sign-in",
      render: (u) => (u.lastLoginAt ? dateTimeText(u.lastLoginAt) : "Never"),
    },
    {
      key: "act",
      header: "Last activity",
      render: (u) =>
        u.lastActivityAt ? dateTimeText(u.lastActivityAt) : "None",
    },
    {
      key: "actions",
      header: "Actions",
      render: (u) => (
        <div className="flex flex-wrap justify-end gap-2">
          <Button
            variant="secondary"
            className={small}
            onClick={() => setDialog({ type: "activity", user: u })}
          >
            Activity
          </Button>
          <Button
            variant="secondary"
            className={small}
            onClick={() => setDialog({ type: "edit", user: u })}
          >
            Edit
          </Button>
          <Button
            variant="secondary"
            className={small}
            onClick={() => setDialog({ type: "reset", user: u })}
          >
            Reset password
          </Button>
          <Button
            variant="secondary"
            className={small}
            onClick={() => setDialog({ type: "separate", user: u })}
          >
            Separate login
          </Button>
          <Button
            variant="secondary"
            className={small}
            loading={toggle.isPending && toggle.variables?.id === u.id}
            onClick={() => toggle.mutate(u)}
          >
            {u.isActive ? "Switch off" : "Switch on"}
          </Button>
          <Button
            variant="danger"
            className={small}
            onClick={() => setDialog({ type: "delete", user: u })}
          >
            Delete
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-5">
      <Link
        to="/owner/schools"
        className="flex items-center gap-1 text-sm text-brand"
      >
        <ArrowLeft size={16} aria-hidden="true" /> All schools
      </Link>
      <PageHeader
        title={q.data ? `${q.data.school.name}: users` : "School users"}
        icon={<Users size={24} className="text-brand" aria-hidden="true" />}
        actions={
          <Button onClick={() => setDialog({ type: "add" })}>Add user</Button>
        }
      >
        {q.data ? `School ID ${q.data.school.schoolId}. ` : ""}
        You manage logins and see what each person did and when. Amounts and
        student details stay private to the school.
      </PageHeader>
      <Table
        columns={columns}
        rows={q.data?.rows}
        rowKey={(u) => u.id}
        loading={q.isPending}
        error={q.isError ? errorText(q.error) : undefined}
        onRetry={() => void q.refetch()}
        emptyTitle="No users"
        emptyDescription="Add the first user for this school."
      />

      <section
        aria-label="Your activity in this school"
        className="flex flex-col gap-2"
      >
        <h2 className="text-lg font-semibold text-ink">
          Your activity in this school
        </h2>
        {mine.isPending && <Spinner label="Loading activity" />}
        {mine.isError && (
          <ErrorState
            message={errorText(mine.error)}
            onRetry={() => void mine.refetch()}
          />
        )}
        {mine.data && mine.data.rows.length === 0 && (
          <p className="text-sm text-ink-muted">
            You have not done anything in this school yet.
          </p>
        )}
        {mine.data && mine.data.rows.length > 0 && (
          <ul className="divide-y divide-line rounded-lg border border-line bg-white text-sm">
            {mine.data.rows.map((r) => (
              <li
                key={`${r.at}-${r.action}`}
                className="flex flex-wrap justify-between gap-2 px-4 py-2"
              >
                <span>
                  {OWNER_ACTION_TEXT[r.action] ?? r.action}
                  {r.detail?.user
                    ? `: ${r.detail.user}`
                    : r.detail?.email
                      ? `: ${r.detail.email}`
                      : ""}
                </span>
                <span className="text-ink-muted">{dateTimeText(r.at)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {dialog?.type === "add" && (
        <AddDialog base={base} onClose={() => setDialog(null)} onDone={done} />
      )}
      {dialog?.type === "edit" && (
        <EditDialog
          base={base}
          user={dialog.user}
          onClose={() => setDialog(null)}
          onDone={done}
        />
      )}
      {dialog?.type === "reset" && (
        <ResetDialog
          base={base}
          user={dialog.user}
          onClose={() => setDialog(null)}
          onDone={done}
        />
      )}
      {dialog?.type === "separate" && (
        <SeparateDialog
          base={base}
          user={dialog.user}
          onClose={() => setDialog(null)}
          onDone={done}
        />
      )}
      {dialog?.type === "delete" && (
        <DeleteDialog
          base={base}
          user={dialog.user}
          onClose={() => setDialog(null)}
          onDone={done}
        />
      )}
      {dialog?.type === "activity" && (
        <ActivityDialog
          base={base}
          user={dialog.user}
          onClose={() => setDialog(null)}
        />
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
      <Button
        variant={danger ? "danger" : "primary"}
        disabled={!ready}
        loading={pending}
        onClick={onSave}
      >
        {label}
      </Button>
    </>
  );
}

function AddDialog({ base, onClose, onDone }) {
  const { notify } = useToast();
  const [f, setF] = useState({
    name: "",
    email: "",
    role: "cashier",
    password: "",
  });
  const [fields, setFields] = useState({});
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const save = useMutation({
    mutationFn: () => api(`${base}/users`, { method: "POST", body: f }),
    onSuccess: () =>
      onDone("User added. Tell them the email and the first password."),
    onError: (e) => {
      setFields(e.fields ?? {});
      notify(errorText(e), "error");
    },
  });
  const ready =
    f.name.trim().length >= 2 &&
    EMAIL.test(f.email) &&
    !pwError(f.role, f.password);
  return (
    <Dialog
      open
      title="Add user"
      onClose={onClose}
      footer={
        <Footer
          onClose={onClose}
          pending={save.isPending}
          ready={ready}
          onSave={() => save.mutate()}
          label="Add user"
        />
      }
    >
      <div className="flex flex-col gap-3">
        <Input
          label="Name"
          value={f.name}
          error={fields.name}
          onChange={set("name")}
        />
        <Input
          label="Email (used to sign in)"
          type="email"
          value={f.email}
          error={fields.email}
          onChange={set("email")}
        />
        <Select
          label="Role"
          options={ROLE_OPTIONS}
          value={f.role}
          onChange={set("role")}
        />
        <Input
          label="First password"
          type="password"
          autoComplete="new-password"
          value={f.password}
          hint={`At least ${passwordMin(f.role)} characters. It cannot be seen again.`}
          error={f.password ? pwError(f.role, f.password) : undefined}
          onChange={set("password")}
        />
      </div>
    </Dialog>
  );
}

function EditDialog({ base, user, onClose, onDone }) {
  const { notify } = useToast();
  const [f, setF] = useState({
    name: user.name,
    email: user.email,
    role: user.role,
  });
  const [fields, setFields] = useState({});
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const body = {};
  if (f.name.trim() !== user.name) body.name = f.name.trim();
  if (f.email.trim().toLowerCase() !== user.email) body.email = f.email.trim();
  if (f.role !== user.role) body.role = f.role;
  const save = useMutation({
    mutationFn: () =>
      api(`${base}/users/${user.id}`, { method: "PATCH", body }),
    onSuccess: () =>
      onDone(
        body.role || body.email
          ? "Saved. The person must sign in again."
          : "Details saved.",
      ),
    onError: (e) => {
      setFields(e.fields ?? {});
      notify(errorText(e), "error");
    },
  });
  const ready =
    Object.keys(body).length > 0 &&
    f.name.trim().length >= 2 &&
    EMAIL.test(f.email);
  return (
    <Dialog
      open
      title={`Edit ${user.name}`}
      onClose={onClose}
      footer={
        <Footer
          onClose={onClose}
          pending={save.isPending}
          ready={ready}
          onSave={() => save.mutate()}
          label="Save"
        />
      }
    >
      <div className="flex flex-col gap-3">
        <Input
          label="Name"
          value={f.name}
          error={fields.name}
          onChange={set("name")}
        />
        <Input
          label="Email"
          type="email"
          value={f.email}
          error={fields.email}
          onChange={set("email")}
        />
        <Select
          label="Role"
          options={ROLE_OPTIONS}
          value={f.role}
          onChange={set("role")}
        />
      </div>
    </Dialog>
  );
}

function ResetDialog({ base, user, onClose, onDone }) {
  const { notify } = useToast();
  const [password, setPassword] = useState("");
  const save = useMutation({
    mutationFn: () =>
      api(`${base}/users/${user.id}/reset-password`, {
        method: "POST",
        body: { password },
      }),
    onSuccess: () =>
      onDone("Password reset. The person is signed out everywhere."),
    onError: (e) => notify(errorText(e), "error"),
  });
  return (
    <Dialog
      open
      title={`Reset password: ${user.name}`}
      onClose={onClose}
      footer={
        <Footer
          onClose={onClose}
          pending={save.isPending}
          ready={!pwError(user.role, password)}
          onSave={() => save.mutate()}
          label="Reset password"
        />
      }
    >
      <Input
        label="New password"
        type="password"
        autoComplete="new-password"
        value={password}
        hint={`At least ${passwordMin(user.role)} characters.`}
        error={password ? pwError(user.role, password) : undefined}
        onChange={(e) => setPassword(e.target.value)}
      />
    </Dialog>
  );
}

function SeparateDialog({ base, user, onClose, onDone }) {
  const { notify } = useToast();
  const [f, setF] = useState({ email: "", password: "" });
  const [fields, setFields] = useState({});
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const save = useMutation({
    mutationFn: () =>
      api(`${base}/users/${user.id}/separate-login`, {
        method: "POST",
        body: { email: f.email.trim(), password: f.password },
      }),
    onSuccess: () =>
      onDone(`${user.name} now has a separate login. Tell them the new email.`),
    onError: (e) => {
      setFields(e.fields ?? {});
      notify(errorText(e), "error");
    },
  });
  return (
    <Dialog
      open
      title={`Separate login: ${user.name}`}
      onClose={onClose}
      footer={
        <Footer
          onClose={onClose}
          pending={save.isPending}
          ready={EMAIL.test(f.email.trim()) && !pwError(user.role, f.password)}
          onSave={() => save.mutate()}
          label="Create separate login"
        />
      }
    >
      <div className="flex flex-col gap-3">
        <p className="text-sm text-ink-muted">
          Use this when the school login and the Owner login are the same
          account. {user.name} gets a new email and password for the school. The
          Owner login and all of {user.name}'s past work stay as they are.
        </p>
        <Input
          label="New email for the school login"
          type="email"
          value={f.email}
          error={fields.email}
          onChange={set("email")}
        />
        <Input
          label="New password"
          type="password"
          autoComplete="new-password"
          value={f.password}
          hint={`At least ${passwordMin(user.role)} characters.`}
          error={f.password ? pwError(user.role, f.password) : undefined}
          onChange={set("password")}
        />
      </div>
    </Dialog>
  );
}

function DeleteDialog({ base, user, onClose, onDone }) {
  const { notify } = useToast();
  const [hasHistory, setHasHistory] = useState(false);
  const save = useMutation({
    mutationFn: () => api(`${base}/users/${user.id}`, { method: "DELETE" }),
    onSuccess: () => onDone(`${user.name} deleted.`),
    onError: (e) => {
      if (e.code === "HAS_HISTORY") return setHasHistory(true);
      notify(errorText(e), "error");
    },
  });
  const off = useMutation({
    mutationFn: () =>
      api(`${base}/users/${user.id}`, {
        method: "PATCH",
        body: { isActive: false },
      }),
    onSuccess: () => onDone(`${user.name} is switched off.`),
    onError: (e) => notify(errorText(e), "error"),
  });
  if (hasHistory)
    return (
      <Dialog
        open
        title={`${user.name} cannot be deleted`}
        onClose={onClose}
        footer={
          <Footer
            onClose={onClose}
            pending={off.isPending}
            ready
            onSave={() => off.mutate()}
            label="Switch off instead"
          />
        }
      >
        <p className="text-ink-muted">
          This person has already worked in the system and their name stays on
          those records. Switching the account off stops sign-in and keeps
          everything they did.
        </p>
      </Dialog>
    );
  return (
    <Dialog
      open
      title={`Delete ${user.name}?`}
      onClose={onClose}
      footer={
        <Footer
          onClose={onClose}
          pending={save.isPending}
          ready
          onSave={() => save.mutate()}
          label="Delete"
          danger
        />
      }
    >
      <p className="text-ink-muted">
        The login is erased and the same email can be used again later. A person
        who has already worked in the system cannot be deleted; you can switch
        them off instead.
      </p>
    </Dialog>
  );
}

function ActivityDialog({ base, user, onClose }) {
  const q = useQuery({
    queryKey: ["owner-user-activity", user.id],
    queryFn: () => api(`${base}/users/${user.id}/activity`),
  });
  return (
    <Dialog
      open
      title={`Activity: ${user.name}`}
      onClose={onClose}
      footer={<Button onClick={onClose}>Close</Button>}
    >
      {q.isPending && <Spinner label="Loading activity" />}
      {q.isError && (
        <ErrorState
          message={errorText(q.error)}
          onRetry={() => void q.refetch()}
        />
      )}
      {q.data && q.data.rows.length === 0 && (
        <p className="text-sm text-ink-muted">Nothing yet.</p>
      )}
      {q.data && q.data.rows.length > 0 && (
        <ul className="divide-y divide-line text-sm">
          {q.data.rows.map((r, i) => (
            <li
              key={`${r.at}-${i}`}
              className="flex flex-wrap justify-between gap-2 py-2"
            >
              <span>
                {r.action} · {r.entity}
              </span>
              <span className="text-ink-muted">{dateTimeText(r.at)}</span>
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}
