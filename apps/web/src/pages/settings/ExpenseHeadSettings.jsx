import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../../api/client";
import {
  Badge,
  Button,
  Card,
  Dialog,
  Input,
  Table,
  useToast,
} from "../../components/ui";

/** Admin: expense heads. A deactivated head stays on old vouchers. */
export function ExpenseHeadSettings() {
  const { notify } = useToast();
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const query = useQuery({
    queryKey: ["expense-heads"],
    queryFn: () => api("/api/expense-heads"),
  });
  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: ["expense-heads"] });
  const add = useMutation({
    mutationFn: () =>
      api("/api/expense-heads", { method: "POST", body: { name } }),
    onSuccess: async () => {
      setName("");
      setError("");
      await refresh();
      notify("Head added.", "success");
    },
    onError: (e) => setError(e.fields?.name ?? e.message),
  });
  const [editing, setEditing] = useState(null);
  const columns = [
    { key: "name", header: "Head", render: (h) => h.name },
    {
      key: "status",
      header: "Status",
      render: (h) =>
        h.active ? (
          <Badge tone="success">Active</Badge>
        ) : (
          <Badge tone="neutral">Not in use</Badge>
        ),
    },
    {
      key: "act",
      header: "",
      render: (h) =>
        h.system ? null : (
          <Button variant="secondary" onClick={() => setEditing(h)}>
            Edit
          </Button>
        ),
    },
  ];
  return (
    <div className="flex flex-col gap-4">
      <Card title="Add a head">
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim().length >= 2) add.mutate();
          }}
        >
          <Input
            label="Head name"
            value={name}
            error={error}
            onChange={(e) => setName(e.target.value)}
          />
          <Button
            type="submit"
            loading={add.isPending}
            disabled={name.trim().length < 2}
          >
            Add head
          </Button>
        </form>
      </Card>
      <Table
        columns={columns}
        rows={query.data?.heads}
        rowKey={(h) => h.id}
        loading={query.isPending}
        error={query.isError ? query.error.message : undefined}
        onRetry={() => void query.refetch()}
        emptyTitle="No heads yet"
        emptyDescription="Add the first head above, for example the kind of expense you make most often."
      />
      {editing && (
        <EditHeadDialog
          head={editing}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null);
            // A rename shows up everywhere: vouchers, payments, petty cash, reports.
            await queryClient.invalidateQueries();
            notify("Head saved.", "success");
          }}
        />
      )}
    </div>
  );
}

function EditHeadDialog({ head, onClose, onSaved }) {
  const [name, setName] = useState(head.name);
  const [active, setActive] = useState(head.active);
  const [error, setError] = useState("");
  const changed = name.trim() !== head.name || active !== head.active;
  const save = useMutation({
    mutationFn: () =>
      api(`/api/expense-heads/${head.id}`, {
        method: "PATCH",
        body: {
          ...(name.trim() !== head.name ? { name: name.trim() } : {}),
          active,
        },
      }),
    onSuccess: onSaved,
    onError: (e) => setError(e.fields?.name ?? e.message),
  });
  return (
    <Dialog
      open
      title={`Edit head: ${head.name}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={save.isPending}
            disabled={!changed || name.trim().length < 2}
            onClick={() => save.mutate()}
          >
            Save
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <Input
          label="Head name"
          value={name}
          error={error}
          onChange={(e) => setName(e.target.value)}
        />
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={active}
            onChange={(e) => setActive(e.target.checked)}
          />
          In use (untick to stop using it for new vouchers)
        </label>
        <p className="text-sm text-ink-muted">
          A new name is copied onto every old voucher, payment, petty entry and
          report of this head.
        </p>
      </div>
    </Dialog>
  );
}
