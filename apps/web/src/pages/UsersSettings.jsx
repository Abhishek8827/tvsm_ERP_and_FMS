import { passwordMin, passwordProblem } from "@erp/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import {
  Badge,
  Button,
  ConfirmDialog,
  Dialog,
  Input,
  Pagination,
  Select,
  Table,
  useToast,
  PageHeader,
} from "../components/ui";
import { errorText } from "../lib/rupees";
import { dateTimeText } from "../lib/dates";

const ROLE_OPTIONS = [
  { value: "cashier", label: "Cashier" },
  { value: "accountant", label: "Accountant" },
  { value: "teacher", label: "Teacher" },
  { value: "principal", label: "Principal" },
  { value: "admin", label: "Admin" },
];
const roleName = (r) => ROLE_OPTIONS.find((o) => o.value === r)?.label ?? r;

/** Admin: create accounts, reset passwords, change role, switch an account off or on. */
export function UsersSettings() {
  const { notify } = useToast();
  const { user: me } = useAuth();
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [dialog, setDialog] = useState(null); // { type: 'create' | 'reset' | 'edit' | 'delete', user? }
  const query = useQuery({
    queryKey: ["users", page],
    queryFn: () => api(`/api/users?page=${page}&pageSize=25`),
  });
  const patch = useMutation({
    mutationFn: ({ id, body }) =>
      api(`/api/users/${id}`, { method: "PATCH", body }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["users"] });
      notify("Saved.", "success");
    },
    onError: (e) => notify(errorText(e), "error"),
  });
  const done = async (msg) => {
    await queryClient.invalidateQueries({ queryKey: ["users"] });
    notify(msg, "success");
    setDialog(null);
  };

  const columns = [
    {
      key: "name",
      header: "Name",
      render: (u) => <span className="font-medium">{u.name}</span>,
    },
    { key: "email", header: "Email", render: (u) => u.email },
    { key: "role", header: "Role", render: (u) => roleName(u.role) },
    {
      key: "status",
      header: "Status",
      render: (u) =>
        u.isActive ? (
          <Badge tone="success">Active</Badge>
        ) : (
          <Badge tone="danger">Off</Badge>
        ),
    },
    {
      key: "last",
      header: "Last login",
      render: (u) => (u.lastLoginAt ? dateTimeText(u.lastLoginAt) : "Never"),
    },
    {
      key: "act",
      header: "",
      render: (u) => (
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            onClick={() => setDialog({ type: "reset", user: u })}
          >
            Reset password
          </Button>
          <Button
            variant="secondary"
            onClick={() => setDialog({ type: "edit", user: u })}
          >
            Edit details
          </Button>
          {u.id !== me?.id && (
            <Button
              variant="secondary"
              loading={patch.isPending && patch.variables?.id === u.id}
              onClick={() =>
                patch.mutate({ id: u.id, body: { isActive: !u.isActive } })
              }
            >
              {u.isActive ? "Switch off" : "Switch on"}
            </Button>
          )}
          {u.id !== me?.id && (
            <Button
              variant="secondary"
              onClick={() => setDialog({ type: "delete", user: u })}
            >
              Delete
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PageHeader title="Users & Permissions" />
        <Button onClick={() => setDialog({ type: "create" })}>Add user</Button>
      </div>
      <Table
        columns={columns}
        rows={query.data?.rows}
        rowKey={(u) => u.id}
        loading={query.isPending}
        error={query.isError ? errorText(query.error) : null}
        onRetry={() => void query.refetch()}
        emptyTitle="No users yet"
      />
      {query.data && query.data.total > 25 && (
        <Pagination
          page={page}
          pageSize={25}
          total={query.data.total}
          onPageChange={setPage}
        />
      )}
      {dialog?.type === "create" && (
        <CreateDialog onClose={() => setDialog(null)} onDone={done} />
      )}
      {dialog?.type === "reset" && (
        <ResetDialog
          user={dialog.user}
          onClose={() => setDialog(null)}
          onDone={done}
        />
      )}
      {dialog?.type === "edit" && (
        <EditDialog
          user={dialog.user}
          onClose={() => setDialog(null)}
          onDone={done}
        />
      )}
      {dialog?.type === "delete" && (
        <DeleteDialog
          user={dialog.user}
          onClose={() => setDialog(null)}
          onDone={done}
        />
      )}
    </div>
  );
}

const pwError = (role, p) => passwordProblem(role, p);

/** A Teacher login points to one active teaching staff record (it decides which class they see). */
function TeacherStaffSelect({ value, onChange, error }) {
  const staff = useQuery({
    queryKey: ["employees", "teaching-active"],
    queryFn: () =>
      api("/api/employees?group=teaching&status=active&pageSize=100"),
  });
  const options = [
    {
      value: "",
      label: staff.isPending ? "Loading staff..." : "Choose the staff member",
    },
    ...(staff.data?.rows ?? []).map((e) => ({
      value: e.id,
      label: e.empCode ? `${e.name} (${e.empCode})` : e.name,
    })),
  ];
  return (
    <>
      <Select
        label="Staff record of this teacher"
        options={options}
        value={value}
        onChange={onChange}
        error={error}
      />
      {staff.isError && (
        <p role="alert" className="text-sm text-danger">
          Could not load the staff list. {staff.error.message}
        </p>
      )}
    </>
  );
}

function CreateDialog({ onClose, onDone }) {
  const { notify } = useToast();
  const [f, setF] = useState({
    name: "",
    email: "",
    role: "cashier",
    employeeId: "",
    password: "",
  });
  const [fields, setFields] = useState({});
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const save = useMutation({
    mutationFn: () => {
      const { employeeId, ...rest } = f;
      return api("/api/users", {
        method: "POST",
        body: f.role === "teacher" ? { ...rest, employeeId } : rest,
      });
    },
    onSuccess: () => onDone("User created."),
    onError: (e) => {
      setFields(e.fields ?? {});
      notify(errorText(e), "error");
    },
  });
  const ready =
    f.name.trim().length >= 2 &&
    /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email) &&
    !pwError(f.role, f.password) &&
    (f.role !== "teacher" || f.employeeId !== "");
  return (
    <Dialog
      open
      title="Add user"
      onClose={onClose}
      footer={
        <>
          <Button
            variant="secondary"
            onClick={onClose}
            disabled={save.isPending}
          >
            Cancel
          </Button>
          <Button
            disabled={!ready}
            loading={save.isPending}
            onClick={() => save.mutate()}
          >
            Create user
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <Input
          label="Full name"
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
        {f.role === "teacher" && (
          <TeacherStaffSelect
            value={f.employeeId}
            onChange={set("employeeId")}
            error={fields.employeeId}
          />
        )}
        <Input
          label="Password"
          type="password"
          autoComplete="new-password"
          value={f.password}
          hint={`At least ${passwordMin(f.role)} characters. Tell it to the person; it cannot be seen again.`}
          error={f.password ? pwError(f.role, f.password) : undefined}
          onChange={set("password")}
        />
      </div>
    </Dialog>
  );
}

function ResetDialog({ user, onClose, onDone }) {
  const { notify } = useToast();
  const [password, setPassword] = useState("");
  const save = useMutation({
    mutationFn: () =>
      api(`/api/users/${user.id}/reset-password`, {
        method: "POST",
        body: { password },
      }),
    onSuccess: () =>
      onDone(
        `Password changed for ${user.name}. They are signed out everywhere.`,
      ),
    onError: (e) => notify(errorText(e), "error"),
  });
  return (
    <Dialog
      open
      title={`Reset password: ${user.name}`}
      onClose={onClose}
      footer={
        <>
          <Button
            variant="secondary"
            onClick={onClose}
            disabled={save.isPending}
          >
            Cancel
          </Button>
          <Button
            disabled={!!pwError(user.role, password)}
            loading={save.isPending}
            onClick={() => save.mutate()}
          >
            Set new password
          </Button>
        </>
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

function EditDialog({ user, onClose, onDone }) {
  const { notify } = useToast();
  const [name, setName] = useState(user.name);
  const [role, setRole] = useState(user.role);
  const [employeeId, setEmployeeId] = useState(user.employeeId ?? "");
  const body = {};
  if (name.trim() !== user.name) body.name = name.trim();
  if (role !== user.role) body.role = role;
  if (role === "teacher" && employeeId && employeeId !== user.employeeId)
    body.employeeId = employeeId;
  const save = useMutation({
    mutationFn: () => api(`/api/users/${user.id}`, { method: "PATCH", body }),
    onSuccess: () =>
      onDone(
        body.role ? "Saved. The person must sign in again." : "Details saved.",
      ),
    onError: (e) => notify(errorText(e), "error"),
  });
  return (
    <Dialog
      open
      title={`Edit details: ${user.name}`}
      onClose={onClose}
      footer={
        <>
          <Button
            variant="secondary"
            onClick={onClose}
            disabled={save.isPending}
          >
            Cancel
          </Button>
          <Button
            disabled={
              Object.keys(body).length === 0 ||
              name.trim().length < 2 ||
              (role === "teacher" && !employeeId)
            }
            loading={save.isPending}
            onClick={() => save.mutate()}
          >
            Save
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <Input
          label="Full name"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <Select
          label="Role"
          options={ROLE_OPTIONS}
          value={role}
          onChange={(e) => setRole(e.target.value)}
        />
        {role === "teacher" && (
          <TeacherStaffSelect
            value={employeeId}
            onChange={(e) => setEmployeeId(e.target.value)}
          />
        )}
      </div>
    </Dialog>
  );
}

function DeleteDialog({ user, onClose, onDone }) {
  const { notify } = useToast();
  const [hasHistory, setHasHistory] = useState(false);
  const del = useMutation({
    mutationFn: () => api(`/api/users/${user.id}`, { method: "DELETE" }),
    onSuccess: () => onDone(`${user.name} deleted.`),
    onError: (e) => {
      // A person who has worked in the system keeps their name on the records: offer to switch off instead.
      if (e.code === "HAS_HISTORY") return setHasHistory(true);
      notify(errorText(e), "error");
      onClose();
    },
  });
  const off = useMutation({
    mutationFn: () =>
      api(`/api/users/${user.id}`, {
        method: "PATCH",
        body: { isActive: false },
      }),
    onSuccess: () => onDone(`${user.name} is switched off.`),
    onError: (e) => {
      notify(errorText(e), "error");
      onClose();
    },
  });
  if (hasHistory)
    return (
      <ConfirmDialog
        open
        title={`${user.name} cannot be deleted`}
        description="This person has already worked in the system, and their name stays on those records. Switch the account off instead: they cannot sign in, and everything they did stays intact."
        confirmLabel="Switch off instead"
        loading={off.isPending}
        onConfirm={() => off.mutate()}
        onCancel={onClose}
      />
    );
  return (
    <ConfirmDialog
      open
      tone="danger"
      title={`Delete ${user.name}?`}
      description="This removes the login for good, so the same email can be used again later. It works only for an account that has never done any work in the system; otherwise you can switch it off instead."
      confirmLabel="Delete user"
      loading={del.isPending}
      onConfirm={() => del.mutate()}
      onCancel={onClose}
    />
  );
}
