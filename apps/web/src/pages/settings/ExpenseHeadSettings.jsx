import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../../api/client';
import { Button, Dialog, Input, Table, useToast } from '../../components/ui';
import { errorText } from '../../lib/rupees';

function HeadDialog({ head, onClose, onSaved }) {
  const [name, setName] = useState(head?.name ?? '');
  const [active, setActive] = useState(head?.active ?? true);
  const [error, setError] = useState('');
  const changed = !head || name.trim() !== head.name || active !== head.active;
  const save = useMutation({
    mutationFn: () =>
      head
        ? api(`/api/expense-heads/${head.id}`, {
            method: 'PATCH',
            body: { ...(name.trim() !== head.name ? { name: name.trim() } : {}), active },
          })
        : api('/api/expense-heads', { method: 'POST', body: { name: name.trim() } }),
    onSuccess: onSaved,
    onError: (e) => setError(e.fields?.name ?? errorText(e)),
  });
  return (
    <Dialog
      open
      title={head ? `Edit head: ${head.name}` : 'Add expense head'}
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
            {head ? 'Save' : 'Add head'}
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
        {head && (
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
              A new name is copied onto every old voucher, payment, petty entry and report of this
              head.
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
    mutationFn: () => api(`/api/expense-heads/${head.id}`, { method: 'DELETE' }),
    onSuccess: onDone,
    onError: (e) => {
      notify(errorText(e), 'error');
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
          <Button variant="danger" loading={del.isPending} onClick={() => del.mutate()}>
            Delete
          </Button>
        </>
      }
    >
      <p className="text-sm">
        A head can be deleted only if no voucher, payment or petty cash entry has ever used it.
        Otherwise untick &quot;In use&quot; in Edit instead.
      </p>
    </Dialog>
  );
}

/** Admin: expense heads. Delete works only for unused heads; system heads are locked. */
export function ExpenseHeadSettings() {
  const { notify } = useToast();
  const queryClient = useQueryClient();
  const [dialog, setDialog] = useState(null); // {kind:'add'|'edit'|'delete', head}
  const query = useQuery({ queryKey: ['expense-heads'], queryFn: () => api('/api/expense-heads') });
  const done = (msg) => async () => {
    setDialog(null);
    // A rename or delete shows up everywhere: vouchers, payments, petty cash, reports.
    await queryClient.invalidateQueries();
    notify(msg, 'success');
  };
  const columns = [
    { key: 'no', header: 'S.No.', render: (h) => h._i + 1 },
    {
      key: 'name',
      header: 'Expense Head',
      render: (h) => (h.active ? h.name : `${h.name} (not in use)`),
    },
    {
      key: 'act',
      header: 'Actions',
      render: (h) =>
        h.system ? (
          <span className="text-xs text-ink-muted">System head</span>
        ) : (
          <span className="flex gap-2">
            <Button
              variant="secondary"
              aria-label={`Edit ${h.name}`}
              onClick={() => setDialog({ kind: 'edit', head: h })}
            >
              ✎
            </Button>
            <Button
              variant="secondary"
              aria-label={`Delete ${h.name}`}
              onClick={() => setDialog({ kind: 'delete', head: h })}
            >
              🗑
            </Button>
          </span>
        ),
    },
  ];
  const heads = query.data?.heads?.map((h, i) => ({ ...h, _i: i }));
  return (
    <div className="flex flex-col gap-3">
      <div className="flex justify-end">
        <Button onClick={() => setDialog({ kind: 'add' })}>Add Expense Head</Button>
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
      {dialog?.kind === 'add' && (
        <HeadDialog onClose={() => setDialog(null)} onSaved={done('Head added.')} />
      )}
      {dialog?.kind === 'edit' && (
        <HeadDialog
          head={dialog.head}
          onClose={() => setDialog(null)}
          onSaved={done('Head saved.')}
        />
      )}
      {dialog?.kind === 'delete' && (
        <DeleteDialog
          head={dialog.head}
          onClose={() => setDialog(null)}
          onDone={done('Head deleted.')}
        />
      )}
    </div>
  );
}
