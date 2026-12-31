import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Trash2 } from "lucide-react";
import { useState } from "react";
import { api } from "../../api/client";
import {
  Button,
  Dialog,
  HoverTip,
  Input,
  Table,
  useToast,
} from "../../components/ui";
import { errorText } from "../../lib/rupees";

function HeadDialog({ head, onClose, onSaved }) {
  const [name, setName] = useState(head?.name ?? "");
  const [active, setActive] = useState(head?.active ?? true);
  const [staffPayment, setStaffPayment] = useState(head?.staffPayment ?? false);
  const [error, setError] = useState("");
  const changed =
    !head ||
    name.trim() !== head.name ||
    active !== head.active ||
    staffPayment !== !!head.staffPayment;
  const save = useMutation({
    mutationFn: () =>
      head
        ? api(`/api/expense-heads/${head.id}`, {
            method: "PATCH",
            body: {
              ...(name.trim() !== head.name ? { name: name.trim() } : {}),
              active,
              staffPayment,
            },
          })
        : api("/api/expense-heads", {
            method: "POST",
            body: { name: name.trim(), staffPayment },
          }),
    onSuccess: onSaved,
    onError: (e) => setError(e.fields?.name ?? errorText(e)),
  });
  return (
    <Dialog
      open
      title={head ? `Edit head: ${head.name}` : "Add expense head"}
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
            {head ? "Save" : "Add head"}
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
        {!head?.system && (
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-1"
              checked={staffPayment}
              onChange={(e) => setStaffPayment(e.target.checked)}
            />
            <span>
              Staff payment head (salary or advance). A voucher on this head
              asks for the employee and the type.
            </span>
          </label>
        )}
        {head && !head.system && (
          <>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={active}
                onChange={(e) => setActive(e.target.checked)}
              />
              In use (untick to stop using it for new vouchers)
            </label>
            <p className="text-sm text-ink-muted">
              A new name is copied onto every old voucher, payment, petty entry
              and report of this head.
            </p>
          </>
        )}
      </div>
    </Dialog>
  );
}

function DeleteDialog({ head, onClose, onDone }) {
  const { notify } = useToast();
  const del = useMutation({
    mutationFn: () =>
      api(`/api/expense-heads/${head.id}`, { method: "DELETE" }),
    onSuccess: onDone,
    onError: (e) => {
      notify(errorText(e), "error");
      onClose();
    },
  });
  return (
    <Dialog
      open
      title={`Delete head: ${head.name}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="danger"
            disabled={head.system}
            loading={del.isPending}
            onClick={() => del.mutate()}
          >
            Delete
          </Button>
        </>
      }
    >
      <p className="text-sm">
        {head.system
          ? "This head is used by the system (the petty cash fund or the transport account), so it cannot be deleted. You can rename it with Edit; the new name shows everywhere."
          : 'A head can be deleted only if no voucher, payment or petty cash entry has ever used it. Otherwise untick "In use" in Edit instead.'}
      </p>
    </Dialog>
  );
}

/** Admin: expense heads. Delete works only for unused heads; system heads can be renamed only. */
export function ExpenseHeadSettings() {
  const { notify } = useToast();
  const queryClient = useQueryClient();
  const [dialog, setDialog] = useState(null); // {kind:'add'|'edit'|'delete', head}
  const query = useQuery({
    queryKey: ["expense-heads"],
    queryFn: () => api("/api/expense-heads"),
  });
  const done = (msg) => async () => {
    setDialog(null);
    // A rename or delete shows up everywhere: vouchers, payments, petty cash, reports.
    await queryClient.invalidateQueries();
    notify(msg, "success");
  };
  const columns = [
    { key: "no", header: "S.No.", render: (h) => h._i + 1 },
    {
      key: "name",
      header: "Expense Head",
      render: (h) => (
        <span>
          {h.active ? h.name : `${h.name} (not in use)`}
          {h.system && (
            <span className="ml-2 text-xs text-ink-muted">System head</span>
          )}
          {h.staffPayment && (
            <span className="ml-2 text-xs text-ink-muted">Staff payment</span>
          )}
        </span>
      ),
    },
    {
      key: "act",
      header: "Actions",
      render: (h) => (
        <span className="flex gap-1.5">
          <HoverTip label="Edit" side="bottom">
            <button
              type="button"
              aria-label={`Edit ${h.name}`}
              onClick={() => setDialog({ kind: "edit", head: h })}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-brand-ink transition hover:bg-brand-soft hover:ring-1 hover:ring-brand/30"
            >
              <Pencil size={16} />
            </button>
          </HoverTip>
          <HoverTip label="Delete" side="bottom">
            <button
              type="button"
              aria-label={`Delete ${h.name}`}
              onClick={() => setDialog({ kind: "delete", head: h })}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-danger transition hover:bg-danger-soft hover:ring-1 hover:ring-danger/30"
            >
              <Trash2 size={16} />
            </button>
          </HoverTip>
        </span>
      ),
    },
  ];
  const heads = query.data?.heads?.map((h, i) => ({ ...h, _i: i }));
  return (
    <div className="flex flex-col gap-3">
      <div className="flex justify-end">
        <Button onClick={() => setDialog({ kind: "add" })}>
          Add Expense Head
        </Button>
      </div>
      <Table
        columns={columns}
        rows={heads}
        rowKey={(h) => h.id}
        loading={query.isPending}
        error={query.isError ? query.error.message : undefined}
        onRetry={() => void query.refetch()}
        emptyTitle="No heads yet"
        emptyDescription="Add the first expense head."
      />
      {dialog?.kind === "add" && (
        <HeadDialog
          onClose={() => setDialog(null)}
          onSaved={done("Head added.")}
        />
      )}
      {dialog?.kind === "edit" && (
        <HeadDialog
          head={dialog.head}
          onClose={() => setDialog(null)}
          onSaved={done("Head saved.")}
        />
      )}
      {dialog?.kind === "delete" && (
        <DeleteDialog
          head={dialog.head}
          onClose={() => setDialog(null)}
          onDone={done("Head deleted.")}
        />
      )}
    </div>
  );
}
