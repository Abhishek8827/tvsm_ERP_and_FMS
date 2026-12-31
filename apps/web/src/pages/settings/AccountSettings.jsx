import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { formatINR, paiseToRupeesString } from "@erp/shared";
import { api } from "../../api/client";
import { Icon } from "../../components/Icons";
import {
  Button,
  Dialog,
  ErrorState,
  Input,
  Spinner,
  useToast,
} from "../../components/ui";
import { errorText, parseRupees } from "../../lib/rupees";

const money = (p) => formatINR(p ?? 0, { hideZeroPaise: true });

function BankDialog({ bank, onClose }) {
  const { notify } = useToast();
  const queryClient = useQueryClient();
  const editing = !!bank;
  const [f, setF] = useState({
    name: bank?.name ?? "",
    last4: "",
    opening: "",
    upi: bank?.defaultForModes?.includes("upi") ?? false,
    active: bank?.active ?? true,
  });
  const [errors, setErrors] = useState({});
  const opening = parseRupees(f.opening);
  const save = useMutation({
    mutationFn: () =>
      editing
        ? api(`/api/banks/${bank.id}`, {
            method: "PATCH",
            body: {
              name: f.name.trim(),
              active: f.active,
              defaultForModes: f.upi ? ["upi"] : [],
            },
          })
        : api("/api/banks", {
            method: "POST",
            body: {
              name: f.name,
              last4: f.last4 || undefined,
              openingPaise: opening.paise || undefined,
              defaultForModes: f.upi ? ["upi"] : [],
            },
          }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["money"] });
      await queryClient.invalidateQueries({ queryKey: ["banks"] });
      notify(
        editing ? "Bank account saved." : "Bank account added.",
        "success",
      );
      onClose();
    },
    onError: (e) => {
      setErrors(e.fields ?? {});
      notify(errorText(e), "error");
    },
  });
  return (
    <Dialog
      fullOnPhone
      open
      title={editing ? `Edit bank account: ${bank.name}` : "Add bank account"}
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
            loading={save.isPending}
            disabled={f.name.trim().length < 2 || (!editing && !!opening.error)}
            onClick={() => save.mutate()}
          >
            {editing ? "Save" : "Add bank"}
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
              onChange={(e) =>
                setF((p) => ({
                  ...p,
                  last4: e.target.value.replace(/\D/g, ""),
                }))
              }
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
          />{" "}
          Pre-select for UPI / QR receipts
        </label>
        {editing && (
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={f.active}
              onChange={(e) =>
                setF((p) => ({ ...p, active: e.target.checked }))
              }
            />{" "}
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
    ...Object.fromEntries(
      overview.banks.map((b) => [`bank:${b.id}`, b.openingPaise]),
    ),
  };
  const [text, setText] = useState(() =>
    Object.fromEntries(
      Object.entries(current).map(([k, v]) => [k, paiseToRupeesString(v)]),
    ),
  );
  const [fixed, setFixed] = useState(
    paiseToRupeesString(report.fixedAssetsPaise),
  );
  const [capital, setCapital] = useState(
    paiseToRupeesString(report.capitalPaise),
  );
  const [reason, setReason] = useState("");

  const parsed = Object.fromEntries(
    Object.keys(current).map((k) => [k, parseRupees(text[k])]),
  );
  const fixedP = parseRupees(fixed);
  const capitalP = parseRupees(capital);
  const changedAccounts = Object.keys(current).filter(
    (k) => !parsed[k].error && parsed[k].paise !== current[k],
  );
  const reportChanged =
    !fixedP.error &&
    !capitalP.error &&
    (fixedP.paise !== report.fixedAssetsPaise ||
      capitalP.paise !== report.capitalPaise);
  const anyError =
    Object.values(parsed).some((p) => p.error) ||
    !!fixedP.error ||
    !!capitalP.error;
  const ready =
    !anyError &&
    (changedAccounts.length > 0 || reportChanged) &&
    reason.trim().length >= 3;

  const save = useMutation({
    mutationFn: async () => {
      const done = [];
      for (const account of changedAccounts) {
        await api("/api/money/opening", {
          method: "PUT",
          body: {
            account,
            amountPaise: parsed[account].paise,
            reason: reason.trim(),
          },
        });
        done.push(account);
      }
      if (reportChanged) {
        await api("/api/reports/settings", {
          method: "PUT",
          body: {
            fixedAssetsRupees: fixed,
            capitalRupees: capital,
            reason: reason.trim(),
          },
        });
      }
    },
    onSuccess: async () => {
      setReason("");
      await queryClient.invalidateQueries({ queryKey: ["money"] });
      await queryClient.invalidateQueries({ queryKey: ["petty"] });
      await queryClient.invalidateQueries({ queryKey: ["report-settings"] });
      await queryClient.invalidateQueries({ queryKey: ["report"] });
      notify("Accounts and balances saved.", "success");
    },
    onError: async (e) => {
      // Some lines may already be saved; reload so the screen shows the truth.
      await queryClient.invalidateQueries({ queryKey: ["money"] });
      await queryClient.invalidateQueries({ queryKey: ["report-settings"] });
      notify(errorText(e), "error");
    },
  });

  const field = (key, label) => (
    <div
      key={key}
      className="grid grid-cols-[minmax(0,1fr)_9rem] items-center gap-3"
    >
      <span className="truncate text-sm text-ink">{label}</span>
      <div>
        <input
          aria-label={label}
          inputMode="decimal"
          value={text[key]}
          onChange={(e) => setText((p) => ({ ...p, [key]: e.target.value }))}
          className={`h-10 w-full rounded-md border bg-surface px-3 text-right text-sm text-ink focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20 ${
            parsed[key].error ? "border-danger" : "border-line"
          }`}
        />
        {parsed[key].error && (
          <p className="mt-1 text-xs text-danger">{parsed[key].error}</p>
        )}
      </div>
    </div>
  );
  return (
    <div className="flex flex-col gap-5">
      <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-[minmax(0,35fr)_minmax(0,40fr)_minmax(0,25fr)]">
        <Panel icon="stack" title="Opening Balances (₹)">
          <div className="flex flex-col gap-3">
            {field("cash", "Cash in hand")}
            {field("petty", "Petty cash")}
            {overview.banks.map((b) =>
              field(`bank:${b.id}`, `${b.name} (Bank)`),
            )}
          </div>
        </Panel>
        <Panel icon="bank" title="Bank Accounts">
          <div className="flex flex-col gap-3">
            {overview.banks.length === 0 ? (
              <p className="text-sm text-ink-muted">
                No bank account yet. Add the school's accounts.
              </p>
            ) : (
              <table className="w-full table-fixed text-sm">
                <thead>
                  <tr className="text-left text-xs font-semibold text-ink-muted">
                    <th className="w-[28%] pb-2 pr-2">Bank</th>
                    <th className="w-[26%] pb-2 pr-2">Account No.</th>
                    <th className="pb-2 pr-2 text-right">Balance (₹)</th>
                    <th className="w-12 pb-2 text-center">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {overview.banks.map((b) => (
                    <tr key={b.id}>
                      <td className="truncate py-2 pr-2 font-medium text-ink">
                        {b.name}
                        {!b.active && (
                          <span className="block text-xs text-ink-muted">
                            not in use
                          </span>
                        )}
                      </td>
                      <td className="py-2 pr-2 text-ink-muted">
                        {b.last4 ? `•••• ${b.last4}` : "—"}
                      </td>
                      <td className="py-2 pr-2 text-right tabular-nums text-ink">
                        {money(b.balancePaise)}
                      </td>
                      <td className="py-2 text-center">
                        <button
                          type="button"
                          aria-label={`Edit ${b.name}`}
                          onClick={() => setBankDialog(b)}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-line text-brand-ink transition hover:bg-brand-soft"
                        >
                          <Icon name="pencil" size={15} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <button
              type="button"
              onClick={() => setBankDialog("add")}
              className="inline-flex h-10 items-center justify-center gap-2 self-center rounded-md border border-brand px-4 text-sm font-semibold text-brand-ink transition hover:bg-brand-soft"
            >
              <Icon name="plus" size={16} />
              Add Bank Account
            </button>
          </div>
        </Panel>
        <div className="md:col-span-2 lg:col-span-1">
          <Panel icon="layers" title="Fixed Assets & Capital">
            <div className="flex flex-col gap-4">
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
          </Panel>
        </div>
      </div>
      <hr className="border-line" />
      <Input
        label="Reason for change (required)"
        placeholder="Enter reason for change (e.g., start of new session, balance verification)"
        value={reason}
        onChange={(e) => setReason(e.target.value)}
      />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="flex items-center gap-2 text-sm text-ink-muted">
          <Icon name="info" size={16} className="shrink-0" />
          Every change keeps the old figure and your reason, and is written to
          the audit log.
        </p>
        <Button
          disabled={!ready}
          loading={save.isPending}
          onClick={() => save.mutate()}
        >
          <Icon name="save" size={16} className="mr-2" />
          Save Accounts &amp; Balances
        </Button>
      </div>
      {bankDialog && (
        <BankDialog
          bank={bankDialog === "add" ? null : bankDialog}
          onClose={() => setBankDialog(null)}
        />
      )}
    </div>
  );
}

/** One boxed column of the Accounts section: light-blue header with an icon, then the content. */
function Panel({ icon, title, children }) {
  return (
    <section className="min-w-0 overflow-hidden rounded-md border border-line bg-surface">
      <h3 className="flex items-center gap-2 bg-brand-soft px-4 py-3 text-sm font-semibold text-ink">
        <Icon name={icon} size={18} className="text-brand-ink" />
        {title}
      </h3>
      <div className="p-4">{children}</div>
    </section>
  );
}

/** Admin: where every account starts, the bank accounts, and the Balance Sheet fixed assets / capital. */
export function AccountSettings() {
  const overview = useQuery({
    queryKey: ["money", "overview"],
    queryFn: () => api("/api/money/overview"),
  });
  const report = useQuery({
    queryKey: ["report-settings"],
    queryFn: () => api("/api/reports/settings"),
  });
  if (overview.isPending || report.isPending)
    return <Spinner label="Loading accounts" />;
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
    o.banks.map((b) => `${b.id}:${b.openingPaise}`).join(","),
    report.data.fixedAssetsPaise,
    report.data.capitalPaise,
  ].join("|");
  return <AccountsForm key={key} overview={o} report={report.data} />;
}
