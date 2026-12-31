import { passwordMin, passwordProblem } from "@erp/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ShieldCheck } from "lucide-react";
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
import { dateTimeText } from "../lib/dates";
import { errorText } from "../lib/rupees";

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const pwError = (p) => passwordProblem("owner", p);
const small = "!min-h-8 !px-3 text-xs";

const ACTION_TEXT = {
  create_owner: "Owner added",
  update_owner: "Owner name changed",
  suspend_owner: "Owner switched off",
  reactivate_owner: "Owner switched on",
  reset_owner_password: "Owner password reset",
  delete_owner: "Owner deleted",
};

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

/** Owner: the people who can sign in as the platform Owner. Name, password, on/off and delete. */
export function OwnerOwners() {
  const [dialog, setDialog] = useState(null); // { type: add|edit|reset|delete, owner? }
  const { notify } = useToast();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["owner-owners"],
    queryFn: () => api("/api/owner/owners"),
  });
  const log = useQuery({
    queryKey: ["owner-owners-audit"],
    queryFn: () => api("/api/owner/audit?kind=owners"),
  });
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["owner-owners"] });
    void qc.invalidateQueries({ queryKey: ["owner-owners-audit"] });
  };
  const done = (msg) => {
    setDialog(null);
    notify(msg, "success");
    refresh();
  };
  const toggle = useMutation({
    mutationFn: (o) =>
      api(`/api/owner/owners/${o.id}`, {
        method: "PATCH",
        body: { isActive: !o.isActive },
      }),
    onSuccess: (_r, o) =>
      done(o.isActive ? `${o.name} is switched off.` : `${o.name} is on.`),
    onError: (e) => notify(errorText(e), "error"),
  });

  const columns = [
    {
      key: "name",
      header: "Name",
      render: (o) => (
        <div>
          <p className="font-medium text-ink">
            {o.name}
            {o.isYou && <span className="text-ink-muted"> (you)</span>}
          </p>
          <p className="text-xs text-ink-muted">{o.email}</p>
        </div>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (o) => (
        <Badge tone={o.isActive ? "success" : "danger"}>
          {o.isActive ? "Active" : "Switched off"}
        </Badge>
      ),
    },
    {
      key: "last",
      header: "Last sign-in",
      render: (o) => (o.lastLoginAt ? dateTimeText(o.lastLoginAt) : "Never"),
    },
    {
      key: "actions",
      header: "Actions",
      render: (o) => (
        <div className="flex flex-wrap justify-end gap-2">
          <Button
            variant="secondary"
            className={small}
            onClick={() => setDialog({ type: "edit", owner: o })}
          >
            Edit
          </Button>
          <Button
            variant="secondary"
            className={small}
            onClick={() => setDialog({ type: "reset", owner: o })}
          >
            Reset password
          </Button>
          {!o.isYou && (
            <>
              <Button
                variant="secondary"
                className={small}
                loading={toggle.isPending && toggle.variables?.id === o.id}
                onClick={() => toggle.mutate(o)}
              >
                {o.isActive ? "Switch off" : "Switch on"}
              </Button>
              <Button
                variant="danger"
                className={small}
                onClick={() => setDialog({ type: "delete", owner: o })}
              >
                Delete
              </Button>
            </>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Owners"
        icon={
          <ShieldCheck
            size={24}
            className="text-brand-ink"
            aria-hidden="true"
          />
        }
        actions={
          <Button onClick={() => setDialog({ type: "add" })}>Add Owner</Button>
        }
      >
        The people who can sign in as the platform Owner. An Owner's email is
        never shared with a school login.
      </PageHeader>
      <Table
        columns={columns}
        rows={q.data?.rows}
        rowKey={(o) => o.id}
        loading={q.isPending}
        error={q.isError ? errorText(q.error) : undefined}
        onRetry={() => void q.refetch()}
        emptyTitle="No Owners"
        emptyDescription="Add the first Owner."
      />

      <section
        aria-label="Recent Owner actions"
        className="flex flex-col gap-2"
      >
        <h2 className="text-lg font-semibold text-ink">Recent Owner actions</h2>
        {log.isPending && <Spinner label="Loading actions" />}
        {log.isError && (
          <ErrorState
            message={errorText(log.error)}
            onRetry={() => void log.refetch()}
          />
        )}
        {log.data && log.data.rows.length === 0 && (
          <p className="text-sm text-ink-muted">Nothing yet.</p>
        )}
        {log.data && log.data.rows.length > 0 && (
          <ul className="divide-y divide-line rounded-lg border border-line bg-surface text-sm">
            {log.data.rows.map((r) => (
              <li
                key={`${r.at}-${r.action}-${r.detail?.email}`}
                className="flex flex-wrap justify-between gap-2 px-4 py-2"
              >
                <span>
                  {ACTION_TEXT[r.action] ?? r.action}
                  {r.detail?.email ? `: ${r.detail.email}` : ""}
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
        <AddDialog onClose={() => setDialog(null)} onDone={done} />
      )}
      {dialog?.type === "edit" && (
        <EditDialog
          owner={dialog.owner}
          onClose={() => setDialog(null)}
          onDone={done}
        />
      )}
      {dialog?.type === "reset" && (
        <ResetDialog
          owner={dialog.owner}
          onClose={() => setDialog(null)}
          onDone={done}
        />
      )}
      {dialog?.type === "delete" && (
        <DeleteDialog
          owner={dialog.owner}
          onClose={() => setDialog(null)}
          onDone={done}
        />
      )}
    </div>
  );
}

function AddDialog({ onClose, onDone }) {
  const { notify } = useToast();
  const [f, setF] = useState({ name: "", email: "", password: "" });
  const [fields, setFields] = useState({});
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const save = useMutation({
    mutationFn: () =>
      api("/api/owner/owners", {
        method: "POST",
        body: { ...f, name: f.name.trim(), email: f.email.trim() },
      }),
    onSuccess: () => onDone("Owner added. Give them the email and password."),
    onError: (e) => {
      setFields(e.fields ?? {});
      notify(errorText(e), "error");
    },
  });
  return (
    <Dialog
      open
      title="Add Owner"
      onClose={onClose}
      footer={
        <Footer
          onClose={onClose}
          pending={save.isPending}
          ready={
            f.name.trim().length >= 2 &&
            EMAIL.test(f.email.trim()) &&
            !pwError(f.password)
          }
          onSave={() => save.mutate()}
          label="Add Owner"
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
          hint="Must be a new email. It cannot be the email of a school login."
          onChange={set("email")}
        />
        <Input
          label="First password"
          type="password"
          autoComplete="new-password"
          value={f.password}
          hint={`At least ${passwordMin("owner")} characters. It cannot be seen again.`}
          error={f.password ? pwError(f.password) : undefined}
          onChange={set("password")}
        />
      </div>
    </Dialog>
  );
}

function EditDialog({ owner, onClose, onDone }) {
  const { notify } = useToast();
  const [name, setName] = useState(owner.name);
  const save = useMutation({
    mutationFn: () =>
      api(`/api/owner/owners/${owner.id}`, {
        method: "PATCH",
        body: { name: name.trim() },
      }),
    onSuccess: () => onDone("Name saved."),
    onError: (e) => notify(errorText(e), "error"),
  });
  return (
    <Dialog
      open
      title={`Edit ${owner.name}`}
      onClose={onClose}
      footer={
        <Footer
          onClose={onClose}
          pending={save.isPending}
          ready={name.trim().length >= 2 && name.trim() !== owner.name}
          onSave={() => save.mutate()}
          label="Save"
        />
      }
    >
      <div className="flex flex-col gap-3">
        <Input
          label="Name"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <p className="text-sm text-ink-muted">
          The email ({owner.email}) is the sign-in identity and cannot be
          changed. To use another email, add a new Owner and delete this one.
        </p>
      </div>
    </Dialog>
  );
}

function ResetDialog({ owner, onClose, onDone }) {
  const { notify } = useToast();
  const [password, setPassword] = useState("");
  const save = useMutation({
    mutationFn: () =>
      api(`/api/owner/owners/${owner.id}/reset-password`, {
        method: "POST",
        body: { password },
      }),
    onSuccess: () =>
      onDone("Password reset. The Owner is signed out everywhere."),
    onError: (e) => notify(errorText(e), "error"),
  });
  return (
    <Dialog
      open
      title={`Reset password: ${owner.name}`}
      onClose={onClose}
      footer={
        <Footer
          onClose={onClose}
          pending={save.isPending}
          ready={!pwError(password)}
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
        hint={`At least ${passwordMin("owner")} characters.`}
        error={password ? pwError(password) : undefined}
        onChange={(e) => setPassword(e.target.value)}
      />
    </Dialog>
  );
}

function DeleteDialog({ owner, onClose, onDone }) {
  const { notify } = useToast();
  const save = useMutation({
    mutationFn: () =>
      api(`/api/owner/owners/${owner.id}`, { method: "DELETE" }),
    onSuccess: () => onDone(`${owner.name} deleted.`),
    onError: (e) => notify(errorText(e), "error"),
  });
  return (
    <Dialog
      open
      title={`Delete ${owner.name}?`}
      onClose={onClose}
      footer={
        <Footer
          danger
          onClose={onClose}
          pending={save.isPending}
          ready
          onSave={() => save.mutate()}
          label="Delete"
        />
      }
    >
      <p className="text-ink-muted">
        This erases the sign-in account for {owner.email}. It cannot be undone.
        Past Owner actions keep the name as plain text. If a school login still
        uses this same account, the delete is refused.
      </p>
    </Dialog>
  );
}
