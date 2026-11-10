import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { formatINR, paiseToRupeesString } from '@erp/shared';
import { api } from '../../api/client';
import { Button, Dialog, ErrorState, Input, Spinner, Table, useToast } from '../../components/ui';
import { errorText, parseRupees } from '../../lib/rupees';

const money = (p) => formatINR(p ?? 0, { hideZeroPaise: true });

function BankDialog({ bank, onClose }) {
  const { notify } = useToast();
  const queryClient = useQueryClient();
  const editing = !!bank;
  const [f, setF] = useState({
    name: bank?.name ?? '',
    last4: '',
    opening: '',
    upi: bank?.defaultForModes?.includes('upi') ?? false,
    active: bank?.active ?? true,
  });
  const [errors, setErrors] = useState({});
  const opening = parseRupees(f.opening);
  const save = useMutation({
    mutationFn: () =>
      editing
        ? api(`/api/banks/${bank.id}`, {
            method: 'PATCH',
            body: {
              name: f.name.trim(),
              active: f.active,
              defaultForModes: f.upi ? ['upi'] : [],
            },
          })
        : api('/api/banks', {
            method: 'POST',
            body: {
              name: f.name,
              last4: f.last4 || undefined,
              openingPaise: opening.paise || undefined,
              defaultForModes: f.upi ? ['upi'] : [],
            },
          }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['money'] });
      await queryClient.invalidateQueries({ queryKey: ['banks'] });
      notify(editing ? 'Bank account saved.' : 'Bank account added.', 'success');
      onClose();
    },
    onError: (e) => {
      setErrors(e.fields ?? {});
      notify(errorText(e), 'error');
    },
  });
  return (
    <Dialog
      open
      title={editing ? `Edit bank account: ${bank.name}` : 'Add bank account'}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={save.isPending}>
            Cancel
          </Button>
          <Button
            loading={save.isPending}
            disabled={f.name.trim().length < 2 || (!editing && !!opening.error)}
            onClick={() => save.mutate()}
          >
            {editing ? 'Save' : 'Add bank'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <Input
          label="Bank name"
          value={f.name}
          error={errors.name}
          onChange={(e) => setF((p) => ({ ...p, name: e.target.value }))}
        />
        {!editing && (
          <>
            <Input
              label="Last 4 digits of account (optional)"
              maxLength={4}
              inputMode="numeric"
              value={f.last4}
              error={errors.last4}
              onChange={(e) => setF((p) => ({ ...p, last4: e.target.value.replace(/\D/g, '') }))}
            />
            <Input
              label="Opening balance (₹)"
              inputMode="decimal"
              value={f.opening}
              error={opening.error}
              hint="Can be set only now. Later changes are made in Opening Balances."
              onChange={(e) => setF((p) => ({ ...p, opening: e.target.value }))}
            />
          </>
        )}
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={f.upi}
            onChange={(e) => setF((p) => ({ ...p, upi: e.target.checked }))}
          />{' '}
          Pre-select for UPI / QR receipts
        </label>
        {editing && (
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={f.active}
              onChange={(e) => setF((p) => ({ ...p, active: e.target.checked }))}
            />{' '}
            In use (untick to stop using this account)
          </label>
        )}
      </div>
    </Dialog>
  );
}

function AccountsForm({ overview, report }) {
  const { notify } = useToast();
  const queryClient = useQueryClient();
  const [bankDialog, setBankDialog] = useState(null); // 'add' | bank
  const current = {
    cash: overview.openingCashPaise,
    petty: overview.openingPettyPaise,
    ...Object.fromEntries(overview.banks.map((b) => [`bank:${b.id}`, b.openingPaise])),
  };
  const [text, setText] = useState(() =>
    Object.fromEntries(Object.entries(current).map(([k, v]) => [k, paiseToRupeesString(v)])),
  );
  const [fixed, setFixed] = useState(paiseToRupeesString(report.fixedAssetsPaise));
  const [capital, setCapital] = useState(paiseToRupeesString(report.capitalPaise));
  const [reason, setReason] = useState('');

  const parsed = Object.fromEntries(Object.keys(current).map((k) => [k, parseRupees(text[k])]));
  const fixedP = parseRupees(fixed);
  const capitalP = parseRupees(capital);
  const changedAccounts = Object.keys(current).filter(
    (k) => !parsed[k].error && parsed[k].paise !== current[k],
  );
  const reportChanged =
    !fixedP.error &&
    !capitalP.error &&
    (fixedP.paise !== report.fixedAssetsPaise || capitalP.paise !== report.capitalPaise);
  const anyError = Object.values(parsed).some((p) => p.error) || !!fixedP.error || !!capitalP.error;
  const ready =
    !anyError && (changedAccounts.length > 0 || reportChanged) && reason.trim().length >= 3;

  const save = useMutation({
    mutationFn: async () => {
      const done = [];
      for (const account of changedAccounts) {
        await api('/api/money/opening', {
          method: 'PUT',
          body: { account, amountPaise: parsed[account].paise, reason: reason.trim() },
        });
        done.push(account);
      }
      if (reportChanged) {
        await api('/api/reports/settings', {
          method: 'PUT',
          body: { fixedAssetsRupees: fixed, capitalRupees: capital, reason: reason.trim() },
        });
      }
    },
    onSuccess: async () => {
      setReason('');
      await queryClient.invalidateQueries({ queryKey: ['money'] });
      await queryClient.invalidateQueries({ queryKey: ['petty'] });
      await queryClient.invalidateQueries({ queryKey: ['report-settings'] });
      await queryClient.invalidateQueries({ queryKey: ['report'] });
      notify('Accounts and balances saved.', 'success');
    },
    onError: async (e) => {
      // Some lines may already be saved; reload so the screen shows the truth.
      await queryClient.invalidateQueries({ queryKey: ['money'] });
      await queryClient.invalidateQueries({ queryKey: ['report-settings'] });
      notify(errorText(e), 'error');
    },
  });

  const field = (key, label) => (
    <Input
      key={key}
      label={label}
      inputMode="decimal"
      value={text[key]}
      error={parsed[key].error}
      onChange={(e) => setText((p) => ({ ...p, [key]: e.target.value }))}
    />
  );
  const columns = [
    { key: 'name', header: 'Bank', render: (b) => `${b.name}${b.active ? '' : ' (not in use)'}` },
    { key: 'no', header: 'Account No.', render: (b) => (b.last4 ? `•••• ${b.last4}` : '—') },
    { key: 'bal', header: 'Balance', align: 'right', render: (b) => money(b.balancePaise) },
    {
      key: 'edit',
      header: '',
      render: (b) => (
        <Button variant="secondary" aria-label={`Edit ${b.name}`} onClick={() => setBankDialog(b)}>
          ✎
        </Button>
      ),
    },
  ];
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="flex flex-col gap-3">
          <h3 className="text-sm font-semibold text-ink">Opening Balances (₹)</h3>
          {field('cash', 'Cash in hand')}
          {field('petty', 'Petty cash')}
          {overview.banks.map((b) => field(`bank:${b.id}`, b.name))}
        </div>
        <div className="flex flex-col gap-3">
          <h3 className="text-sm font-semibold text-ink">Bank Accounts</h3>
          <Table
            columns={columns}
            rows={overview.banks}
            rowKey={(b) => b.id}
            emptyTitle="No bank account yet"
            emptyDescription="Add the school's bank accounts."
          />
          <div>
            <Button variant="secondary" onClick={() => setBankDialog('add')}>
              Add Bank Account
            </Button>
          </div>
        </div>
        <div className="flex flex-col gap-3">
          <h3 className="text-sm font-semibold text-ink">Fixed Assets &amp; Capital</h3>
          <Input
            label="Fixed assets (₹)"
            inputMode="decimal"
            value={fixed}
            error={fixedP.error}
            onChange={(e) => setFixed(e.target.value)}
          />
          <Input
            label="Capital / reserve fund (₹)"
            inputMode="decimal"
            value={capital}
            error={capitalP.error}
            onChange={(e) => setCapital(e.target.value)}
          />
        </div>
      </div>
      <div className="flex flex-wrap items-end gap-3 border-t border-line pt-4">
        <div className="min-w-64 flex-1">
          <Input
            label="Reason for change (required)"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </div>
        <Button disabled={!ready} loading={save.isPending} onClick={() => save.mutate()}>
          Save Accounts &amp; Balances
        </Button>
      </div>
      <p className="text-xs text-ink-muted">
        Every change keeps the old figure and your reason, and is written to the audit log.
      </p>
      {bankDialog && (
        <BankDialog
          bank={bankDialog === 'add' ? null : bankDialog}
          onClose={() => setBankDialog(null)}
        />
      )}
    </div>
  );
}

/** Admin: where every account starts, the bank accounts, and the Balance Sheet fixed assets / capital. */
export function AccountSettings() {
  const overview = useQuery({
    queryKey: ['money', 'overview'],
    queryFn: () => api('/api/money/overview'),
  });
  const report = useQuery({
    queryKey: ['report-settings'],
    queryFn: () => api('/api/reports/settings'),
  });
  if (overview.isPending || report.isPending) return <Spinner label="Loading accounts" />;
  const failed = overview.isError ? overview : report.isError ? report : null;
  if (failed)
    return (
      <ErrorState
        message={errorText(failed.error)}
        onRetry={() => {
          void overview.refetch();
          void report.refetch();
        }}
      />
    );
  const o = overview.data;
  const key = [
    o.openingCashPaise,
    o.openingPettyPaise,
    o.banks.map((b) => `${b.id}:${b.openingPaise}`).join(','),
    report.data.fixedAssetsPaise,
    report.data.capitalPaise,
  ].join('|');
  return <AccountsForm key={key} overview={o} report={report.data} />;
}
