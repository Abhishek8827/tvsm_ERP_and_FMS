import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { formatINR } from "@erp/shared";
import { api } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { errorText, parseRupees } from "../lib/rupees";
import {
  Badge,
  Button,
  Card,
  Dialog,
  ErrorState,
  Input,
  Spinner,
  StatCard,
  Table,
  useToast,
} from "../components/ui";
import { StatusBadge } from "./Expenses";
import { PaymentDialog } from "./PayVoucherDialog";
import { RefundDialog } from "./RefundDialog";

const money = (p) => formatINR(p ?? 0, { hideZeroPaise: true });

function AdjustmentDialog({ voucher, open, onClose }) {
  const { notify } = useToast();
  const queryClient = useQueryClient();
  const [f, setF] = useState({ amount: "", reason: "", remark: "" });
  const [errors, setErrors] = useState({});
  const amount = parseRupees(f.amount);
  const add = useMutation({
    mutationFn: () =>
      api(`/api/vouchers/${voucher.id}/adjustments`, {
        method: "POST",
        body: { amountPaise: amount.paise, reason: f.reason, remark: f.remark },
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: ["voucher", voucher.id],
      });
      await queryClient.invalidateQueries({ queryKey: ["vouchers"] });
      notify("Adjustment saved.", "success");
      setF({ amount: "", reason: "", remark: "" });
      onClose();
    },
    onError: (e) => {
      setErrors(e.fields ?? {});
      notify(errorText(e), "error");
    },
  });
  const ready =
    amount.paise > 0 &&
    !amount.error &&
    f.reason.trim().length >= 3 &&
    f.remark.trim().length >= 3;
  return (
    <Dialog
      open={open}
      title="Adjustment (discount / reduction)"
      onClose={onClose}
      footer={
        <>
          <Button
            variant="secondary"
            onClick={onClose}
            disabled={add.isPending}
          >
            Cancel
          </Button>
          <Button
            loading={add.isPending}
            disabled={!ready}
            onClick={() => add.mutate()}
          >
            Save adjustment
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <p className="text-ink-muted">
          Reduces the balance due without any cash or bank payment. Balance due
          now: <b>{money(voucher.balanceDuePaise)}</b>
        </p>
        <Input
          label="Adjustment amount (₹)"
          inputMode="decimal"
          value={f.amount}
          error={amount.error ?? errors.amountPaise}
          onChange={(e) => setF((p) => ({ ...p, amount: e.target.value }))}
        />
        <Input
          label="Reason (required)"
          value={f.reason}
          error={errors.reason}
          onChange={(e) => setF((p) => ({ ...p, reason: e.target.value }))}
        />
        <Input
          label="Supporting remark (required)"
          value={f.remark}
          error={errors.remark}
          onChange={(e) => setF((p) => ({ ...p, remark: e.target.value }))}
        />
      </div>
    </Dialog>
  );
}

function EditDialog({ voucher, canEditAmount, open, onClose }) {
  const { notify } = useToast();
  const queryClient = useQueryClient();
  const [f, setF] = useState({
    date: voucher.date,
    payeeName: voucher.payeeName,
    particulars: voucher.particulars,
    amount: String(voucher.amountPaise / 100),
  });
  const [errors, setErrors] = useState({});
  const amount = parseRupees(f.amount);
  const save = useMutation({
    mutationFn: () => {
      // Send only what changed, so the audit log names only those fields.
      const body = {};
      if (f.date !== voucher.date) body.date = f.date;
      if (!voucher.staff && f.payeeName.trim() !== voucher.payeeName)
        body.payeeName = f.payeeName.trim();
      if (f.particulars.trim() !== voucher.particulars)
        body.particulars = f.particulars.trim();
      if (canEditAmount && amount.paise !== voucher.amountPaise)
        body.amountPaise = amount.paise;
      return api(`/api/vouchers/${voucher.id}`, { method: "PATCH", body });
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: ["voucher", voucher.id],
      });
      await queryClient.invalidateQueries({ queryKey: ["vouchers"] });
      notify("Voucher updated.", "success");
      onClose();
    },
    onError: (e) => {
      setErrors(e.fields ?? {});
      notify(errorText(e), "error");
    },
  });
  const ready =
    f.date &&
    f.particulars.trim().length >= 3 &&
    (voucher.staff || f.payeeName.trim().length >= 2) &&
    (!canEditAmount || (amount.paise > 0 && !amount.error));
  return (
    <Dialog
      open={open}
      title="Edit voucher details"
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
            disabled={!ready}
            onClick={() => save.mutate()}
          >
            Save changes
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <Input
          label="Date"
          type="date"
          value={f.date}
          error={errors.date}
          onChange={(e) => setF((p) => ({ ...p, date: e.target.value }))}
        />
        <Input
          label="Payee name"
          value={f.payeeName}
          disabled={!!voucher.staff}
          error={errors.payeeName}
          onChange={(e) => setF((p) => ({ ...p, payeeName: e.target.value }))}
        />
        <Input
          label="Particulars"
          value={f.particulars}
          error={errors.particulars}
          onChange={(e) => setF((p) => ({ ...p, particulars: e.target.value }))}
        />
        {canEditAmount ? (
          <Input
            label="Amount (₹)"
            inputMode="decimal"
            value={f.amount}
            error={amount.error ?? errors.amountPaise}
            onChange={(e) => setF((p) => ({ ...p, amount: e.target.value }))}
          />
        ) : (
          <p className="text-sm text-ink-muted">
            The amount cannot be changed here. Use "Add adjustment" to reduce
            what is still due.
          </p>
        )}
      </div>
    </Dialog>
  );
}

export function ExpenseVoucher() {
  const { id } = useParams();
  const { canDo } = useAuth();
  const [refunding, setRefunding] = useState(null);
  const [dialog, setDialog] = useState(null); // 'pay' | 'adjust' | 'edit'
  const query = useQuery({
    queryKey: ["voucher", id],
    queryFn: () => api(`/api/vouchers/${id}`),
  });
  if (query.isPending) return <Spinner label="Loading voucher" />;
  if (query.isError)
    return (
      <ErrorState
        message={query.error.message}
        onRetry={() => void query.refetch()}
      />
    );
  const v = query.data;
  const canPay =
    canDo("expense.write") && v.status === "approved" && v.balanceDuePaise > 0;
  const canEdit = canDo("expense.write") && v.status === "approved";
  const canEditAmount =
    canDo("expense.amount.edit") &&
    !v.staff &&
    v.payments.length === 0 &&
    v.adjustments.length === 0;

  const payCols = [
    { key: "sno", header: "S.No", render: (p) => p.seq },
    { key: "date", header: "Date", render: (p) => p.date },
    {
      key: "mode",
      header: "Mode",
      render: (p) => (p.mode === "bank" ? `Bank: ${p.bankName ?? ""}` : "Cash"),
    },
    { key: "details", header: "Details", render: (p) => p.details || "-" },
    {
      key: "amount",
      header: "Amount",
      align: "right",
      render: (p) => money(p.amountPaise),
    },
    {
      key: "refunded",
      header: "Refunded",
      align: "right",
      render: (p) => (p.refundedPaise > 0 ? money(p.refundedPaise) : "-"),
    },
    { key: "by", header: "Approved by", render: (p) => p.approvedBy || "-" },
    {
      key: "st",
      header: "",
      render: (p) =>
        p.status === "reversed" ? (
          <Badge tone="danger">Reversed</Badge>
        ) : canPay && p.amountPaise > (p.refundedPaise ?? 0) ? (
          <Button variant="secondary" onClick={() => setRefunding(p)}>
            Refund received
          </Button>
        ) : null,
    },
  ];
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link
            to="/expense-vouchers"
            className="text-sm text-brand-ink hover:underline"
          >
            ← All expenses
          </Link>
          <h1 className="text-2xl font-semibold text-ink">{v.number}</h1>
        </div>
        <StatusBadge status={v.status} />
      </div>
      <Card>
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-ink-muted">Date</dt>
            <dd>{v.date}</dd>
          </div>
          <div>
            <dt className="text-ink-muted">Head</dt>
            <dd>{v.headName}</dd>
          </div>
          <div>
            <dt className="text-ink-muted">Payee</dt>
            <dd>{v.payeeName}</dd>
          </div>
          {v.staff && (
            <div>
              <dt className="text-ink-muted">Staff payment</dt>
              <dd>
                {v.staff.kind === "advance"
                  ? "Advance (taken back from payroll)"
                  : `Salary for ${v.staff.month}`}
                {v.staff.empCode ? ` · Emp. ${v.staff.empCode}` : ""}
              </dd>
            </div>
          )}
          <div>
            <dt className="text-ink-muted">Made by</dt>
            <dd>{v.createdByName ?? "-"}</dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-ink-muted">Particulars</dt>
            <dd>{v.particulars}</dd>
          </div>
          {v.decidedByName && (
            <div>
              <dt className="text-ink-muted">
                {v.status === "rejected" ? "Rejected by" : "Approved by"}
              </dt>
              <dd>{v.decidedByName}</dd>
            </div>
          )}
          {v.rejectionReason && (
            <div>
              <dt className="text-ink-muted">Reason</dt>
              <dd>{v.rejectionReason}</dd>
            </div>
          )}
        </dl>
      </Card>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Amount" value={money(v.amountPaise)} />
        <StatCard label="Paid" value={money(v.paidPaise)} />
        <StatCard label="Adjustment" value={money(v.adjustedPaise)} />
        <StatCard label="Balance due" value={money(v.balanceDuePaise)} />
      </div>
      <div className="flex flex-wrap gap-2">
        {canPay && (
          <Button onClick={() => setDialog("pay")}>Record payment</Button>
        )}
        {canPay && (
          <Button variant="secondary" onClick={() => setDialog("adjust")}>
            Add adjustment
          </Button>
        )}
        {canEdit && (
          <Button variant="secondary" onClick={() => setDialog("edit")}>
            Edit details
          </Button>
        )}
      </div>
      <Card title="Payments">
        <Table
          columns={payCols}
          rows={v.payments}
          rowKey={(p) => p.id}
          emptyTitle="No payment yet"
          emptyDescription={
            v.status === "approved"
              ? "Record the first payment above."
              : "A voucher can be paid only after approval."
          }
        />
      </Card>
      {v.refunds.length > 0 && (
        <Card title="Refunds received">
          <ul className="flex flex-col gap-2 text-sm">
            {v.refunds.map((r) => (
              <li key={r.id}>
                <b>{money(r.amountPaise)}</b> on {r.date},{" "}
                {r.mode === "bank" ? `bank: ${r.bankName ?? ""}` : "cash"} -{" "}
                {r.reason}
                {r.returnedBy ? ` (${r.returnedBy})` : ""}
              </li>
            ))}
          </ul>
        </Card>
      )}
      {v.adjustments.length > 0 && (
        <Card title="Adjustments">
          <ul className="flex flex-col gap-2 text-sm">
            {v.adjustments.map((a) => (
              <li key={`${a.at}-${a.amountPaise}`}>
                <b>{money(a.amountPaise)}</b> - {a.reason} ({a.remark})
                {a.byName ? `, ${a.byName}` : ""}
              </li>
            ))}
          </ul>
        </Card>
      )}
      {dialog === "pay" && (
        <PaymentDialog voucher={v} open onClose={() => setDialog(null)} />
      )}
      {refunding && (
        <RefundDialog
          voucher={v}
          payment={refunding}
          open
          onClose={() => setRefunding(null)}
        />
      )}
      {dialog === "adjust" && (
        <AdjustmentDialog voucher={v} open onClose={() => setDialog(null)} />
      )}
      {dialog === "edit" && (
        <EditDialog
          voucher={v}
          canEditAmount={canEditAmount}
          open
          onClose={() => setDialog(null)}
        />
      )}
    </div>
  );
}
