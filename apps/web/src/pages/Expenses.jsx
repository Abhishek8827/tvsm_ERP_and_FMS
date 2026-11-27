import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { formatINR } from "@erp/shared";
import { api, newIdempotencyKey } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { approveAfter } from "../lib/approveAfter";
import { errorText, parseRupees, todayInput } from "../lib/rupees";
import {
  Badge,
  Button,
  ConfirmDialog,
  Dialog,
  FilterBar,
  Input,
  Pagination,
  Select,
  StatCard,
  Spinner,
  Table,
  useToast,
  PageHeader,
} from "../components/ui";
import { PaymentDialog } from "./PayVoucherDialog";

const money = (p) => formatINR(p ?? 0, { hideZeroPaise: true });
const STATUS_TONE = {
  pending: "warning",
  approved: "success",
  rejected: "danger",
  cancelled: "neutral",
};
const STATUS_LABEL = {
  pending: "Awaiting approval",
  approved: "Approved",
  rejected: "Rejected",
  cancelled: "Cancelled",
};
export const StatusBadge = ({ status }) => (
  <Badge tone={STATUS_TONE[status] ?? "neutral"}>
    {STATUS_LABEL[status] ?? status}
  </Badge>
);

/** Admin makes a school expense voucher (Rs 500 or more). Under Rs 500 belongs to Petty Cash. */
function NewVoucherDialog({ open, onClose, onSaveAndPay }) {
  const { notify } = useToast();
  const queryClient = useQueryClient();
  const heads = useQuery({
    queryKey: ["expense-heads"],
    queryFn: () => api("/api/expense-heads"),
    enabled: open,
  });
  const key = useRef(newIdempotencyKey());
  const payNext = useRef(false); // 'Save & pay': open the payment window as soon as it is saved
  const blank = {
    date: todayInput(),
    headId: "",
    payeeName: "",
    particulars: "",
    amount: "",
    employeeId: "",
    kind: "salary",
    month: "",
  };
  const [f, setF] = useState(blank);
  const [errors, setErrors] = useState({});
  const amount = parseRupees(f.amount);
  const set = (patch) => setF((p) => ({ ...p, ...patch }));
  const active = (heads.data?.heads ?? []).filter((h) => h.active);
  const staffHead = active.find((h) => h.id === f.headId)?.staffPayment;
  const people = useQuery({
    queryKey: ["employees", "voucher-picker"],
    queryFn: () => api("/api/employees?status=active&pageSize=100"),
    enabled: open && !!staffHead,
  });
  const create = useMutation({
    mutationFn: async () => {
      const v = await api("/api/vouchers", {
        method: "POST",
        idempotencyKey: key.current,
        body: {
          date: f.date,
          headId: f.headId,
          particulars: f.particulars,
          amountPaise: amount.paise,
          ...(staffHead
            ? {
                staff: {
                  employeeId: f.employeeId,
                  kind: f.kind,
                  ...(f.kind === "salary" ? { month: f.month } : {}),
                },
              }
            : { payeeName: f.payeeName }),
        },
      });
      if (v.status !== "pending") return { voucher: v, approveError: null };
      const { result, approveError } = await approveAfter(
        v,
        `/api/vouchers/${v.id}/approve`,
      );
      return { voucher: { ...v, ...result }, approveError };
    },
    onSuccess: async ({ voucher: v, approveError }) => {
      key.current = newIdempotencyKey();
      await queryClient.invalidateQueries({ queryKey: ["vouchers"] });
      if (approveError)
        notify(
          `Voucher ${v.number} saved, but approving it failed: ${errorText(approveError)} Press Approve on it in the list.`,
          "error",
        );
      else notify(`Voucher ${v.number} saved and approved.`, "success");
      setF(blank);
      setErrors({});
      onClose();
      if (payNext.current && !approveError && v.status === "approved")
        onSaveAndPay?.(v);
      payNext.current = false;
    },
    onError: (e) => {
      payNext.current = false;
      setErrors(e.fields ?? {});
      if (e.status >= 400 && e.status < 500) key.current = newIdempotencyKey();
      notify(errorText(e), "error");
    },
  });
  const ready =
    f.headId &&
    (staffHead
      ? f.employeeId && (f.kind === "advance" || f.month)
      : f.payeeName.trim()) &&
    f.particulars.trim() &&
    !amount.error &&
    amount.paise > 0;
  return (
    <Dialog
      open={open}
      title="New expense voucher"
      onClose={onClose}
      footer={
        <>
          <Button
            variant="secondary"
            onClick={onClose}
            disabled={create.isPending}
          >
            Cancel
          </Button>
          <Button
            variant="secondary"
            loading={create.isPending}
            disabled={!ready}
            onClick={() => create.mutate()}
          >
            Save voucher
          </Button>
          {onSaveAndPay && (
            <Button
              loading={create.isPending}
              disabled={!ready}
              onClick={() => {
                payNext.current = true;
                create.mutate();
              }}
            >
              Save &amp; pay
            </Button>
          )}
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <Input
          label="Date"
          type="date"
          value={f.date}
          max={todayInput()}
          error={errors.date}
          onChange={(e) => set({ date: e.target.value })}
        />
        <Select
          label="Head"
          value={f.headId}
          error={errors.headId}
          options={[
            {
              value: "",
              label: active.length
                ? "Choose a head"
                : "No heads yet. Add one in the Heads tab.",
            },
            ...active.map((h) => ({ value: h.id, label: h.name })),
          ]}
          onChange={(e) => set({ headId: e.target.value })}
        />
        {staffHead ? (
          <>
            <Select
              label="Employee"
              value={f.employeeId}
              error={errors.staff}
              options={[
                { value: "", label: "Choose the employee" },
                ...(people.data?.rows ?? []).map((e) => ({
                  value: e.id,
                  label: `${e.name} (${e.empCode})`,
                })),
              ]}
              onChange={(e) => set({ employeeId: e.target.value })}
            />
            <Select
              label="Payment type"
              value={f.kind}
              options={[
                { value: "salary", label: "Salary" },
                { value: "advance", label: "Advance" },
              ]}
              onChange={(e) => set({ kind: e.target.value })}
            />
            {f.kind === "salary" ? (
              <Input
                label="Salary month"
                type="month"
                value={f.month}
                hint="Only a finalised month, and up to that month's net pay."
                onChange={(e) => set({ month: e.target.value })}
              />
            ) : (
              <p className="text-xs text-ink-muted">
                An advance is taken back from the next payroll. The Admin
                decides how much at finalise; the rest stays for later.
              </p>
            )}
          </>
        ) : (
          <Input
            label="Payee name"
            value={f.payeeName}
            error={errors.payeeName}
            onChange={(e) => set({ payeeName: e.target.value })}
          />
        )}
        <Input
          label="Particulars"
          value={f.particulars}
          error={errors.particulars}
          onChange={(e) => set({ particulars: e.target.value })}
        />
        <Input
          label="Amount (₹)"
          inputMode="decimal"
          value={f.amount}
          error={amount.error ?? errors.amountPaise}
          hint="₹500 or more. Under ₹500 goes to Petty Cash."
          onChange={(e) => set({ amount: e.target.value })}
        />
      </div>
    </Dialog>
  );
}

function VouchersTab({ isAdmin }) {
  const [status, setStatus] = useState("");
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [headId, setHeadId] = useState("");
  const [creating, setCreating] = useState(false);
  const [paying, setPaying] = useState(null); // the voucher row being paid
  const [deciding, setDeciding] = useState(null); // { row, kind: 'approve' | 'reject' }
  const [reason, setReason] = useState("");
  const { notify } = useToast();
  const queryClient = useQueryClient();
  // The Principal decides right from the list (no need to open the voucher first).
  const decide = useMutation({
    mutationFn: () =>
      api(`/api/vouchers/${deciding.row.id}/${deciding.kind}`, {
        method: "POST",
        body: deciding.kind === "reject" ? { reason } : {},
      }),
    onSuccess: async () => {
      for (const key of ["vouchers", "money", "voucher"])
        await queryClient.invalidateQueries({ queryKey: [key] });
      notify(
        deciding.kind === "approve" ? "Voucher approved." : "Voucher rejected.",
        "success",
      );
      setDeciding(null);
    },
    onError: (e) => notify(errorText(e), "error"),
  });
  useEffect(() => {
    const t = window.setTimeout(() => {
      setQ(search.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(t);
  }, [search]);
  const query = useQuery({
    queryKey: ["vouchers", { status, q, from, to, page, pageSize, headId }],
    queryFn: () => {
      const p = new URLSearchParams({ page, pageSize });
      if (status) p.set("status", status);
      if (q) p.set("q", q);
      if (from) p.set("from", from);
      if (to) p.set("to", to);
      if (headId) p.set("headId", headId);
      return api(`/api/vouchers?${p}`);
    },
    placeholderData: keepPreviousData,
  });
  const reset = (setter) => (e) => {
    setter(e.target.value);
    setPage(1);
  };
  const d = query.data;
  const cols = [
    {
      key: "no",
      header: "Voucher no.",
      render: (r) => (
        <Link
          className="font-medium text-brand hover:underline"
          to={`/expense-vouchers/${r.id}`}
        >
          {r.number}
        </Link>
      ),
    },
    { key: "date", header: "Date", render: (r) => r.date },
    {
      key: "amount",
      header: "Amount",
      align: "right",
      render: (r) => money(r.amountPaise),
    },
    { key: "head", header: "Head", render: (r) => r.headName },
    {
      key: "payee",
      header: "Payee name",
      render: (r) =>
        r.staff
          ? `${r.payeeName} · ${r.staff.kind === "advance" ? "Advance" : `Salary ${r.staff.month}`}`
          : r.payeeName,
    },
    { key: "part", header: "Particular", render: (r) => r.particulars },
    {
      key: "due",
      header: "Balance due",
      align: "right",
      render: (r) => (r.status === "approved" ? money(r.balanceDuePaise) : "-"),
    },
    {
      key: "paid",
      header: "Paid",
      align: "right",
      render: (r) => money(r.paidPaise),
    },
    {
      key: "adj",
      header: "Adjustment paid",
      align: "right",
      render: (r) => money(r.adjustedPaise),
    },
    {
      key: "status",
      header: "Status",
      render: (r) => (
        <div className="flex items-center gap-2">
          <StatusBadge status={r.status} />
          {isAdmin && r.status === "pending" && (
            <>
              <Button
                className="min-h-8 px-3 max-md:min-h-10"
                onClick={() => {
                  setReason("");
                  setDeciding({ row: r, kind: "approve" });
                }}
              >
                Approve
              </Button>
              <Button
                variant="danger"
                className="min-h-8 px-3 max-md:min-h-10"
                onClick={() => {
                  setReason("");
                  setDeciding({ row: r, kind: "reject" });
                }}
              >
                Reject
              </Button>
            </>
          )}
          {/* Only the Admin pays, only after approval, only while something is still due. */}
          {isAdmin && r.status === "approved" && r.balanceDuePaise > 0 && (
            <Button
              className="min-h-8 px-3 max-md:min-h-10"
              onClick={() => setPaying(r)}
            >
              Pay
            </Button>
          )}
        </div>
      ),
    },
  ];
  const rows = d?.rows?.map((r, i) => ({
    ...r,
    _n: (page - 1) * pageSize + i + 1,
  }));
  const withNo = [{ key: "sno", header: "S.No", render: (r) => r._n }, ...cols];
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <StatCard
          label="Awaiting approval"
          value={money(d?.totals?.pending?.paise)}
          caption={`${d?.totals?.pending?.count ?? 0} vouchers`}
        />
        <StatCard
          label="Approved"
          value={money(d?.totals?.approved?.paise)}
          caption={`${d?.totals?.approved?.count ?? 0} vouchers`}
        />
      </div>
      <HeadsOverview
        selected={headId}
        onPick={(id) => {
          setHeadId(id);
          setPage(1);
        }}
      />
      <FilterBar>
        <Select
          label="Status"
          value={status}
          onChange={reset(setStatus)}
          options={[
            { value: "", label: "All" },
            ...Object.entries(STATUS_LABEL).map(([value, label]) => ({
              value,
              label,
            })),
          ]}
        />
        <Input
          label="From"
          type="date"
          value={from}
          onChange={reset(setFrom)}
        />
        <Input label="To" type="date" value={to} onChange={reset(setTo)} />
        <Input
          label="Search"
          placeholder="Voucher no., payee, head"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        {isAdmin && (
          <Button onClick={() => setCreating(true)}>New voucher</Button>
        )}
      </FilterBar>
      <Table
        columns={withNo}
        rows={rows}
        rowKey={(r) => r.id}
        loading={query.isPending}
        error={query.isError ? query.error.message : undefined}
        onRetry={() => void query.refetch()}
        emptyTitle="No vouchers yet"
        emptyDescription={
          isAdmin
            ? 'Use "New voucher" for an expense of ₹500 or more.'
            : "The Admin has not made any voucher for these filters."
        }
      />
      {d && d.total > 0 && (
        <Pagination
          page={page}
          pageSize={pageSize}
          total={d.total}
          onPageChange={setPage}
          onPageSizeChange={(n) => {
            setPageSize(n);
            setPage(1);
          }}
        />
      )}
      {isAdmin && (
        <NewVoucherDialog
          open={creating}
          onClose={() => setCreating(false)}
          onSaveAndPay={setPaying}
        />
      )}
      {paying && (
        <PaymentDialog voucher={paying} open onClose={() => setPaying(null)} />
      )}
      <ConfirmDialog
        open={!!deciding}
        title={
          deciding?.kind === "reject"
            ? "Reject this voucher?"
            : "Approve this voucher?"
        }
        description={
          deciding
            ? `${deciding.row.number} · ${deciding.row.payeeName} · ${money(deciding.row.amountPaise)}. ${
                deciding.kind === "reject"
                  ? "The Admin will see your reason. A rejected voucher cannot be paid."
                  : "After approval the Admin can pay it."
              }`
            : ""
        }
        confirmLabel={deciding?.kind === "reject" ? "Reject" : "Approve"}
        tone={deciding?.kind === "reject" ? "danger" : "primary"}
        requireReason={deciding?.kind === "reject"}
        onReasonChange={setReason}
        loading={decide.isPending}
        onConfirm={() => decide.mutate()}
        onCancel={() => setDeciding(null)}
      />
    </div>
  );
}

function PaymentsTab() {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  useEffect(() => {
    const t = window.setTimeout(() => {
      setQ(search.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(t);
  }, [search]);
  const query = useQuery({
    queryKey: ["expense-payments", { q, page, pageSize }],
    queryFn: () =>
      api(
        `/api/expense-payments?${new URLSearchParams({ page, pageSize, ...(q && { q }) })}`,
      ),
    placeholderData: keepPreviousData,
  });
  const d = query.data;
  const columns = [
    { key: "sno", header: "S.No", render: (r) => r.seq },
    {
      key: "v",
      header: "Voucher no.",
      render: (r) => (
        <Link
          className="text-brand hover:underline"
          to={`/expense-vouchers/${r.voucherId}`}
        >
          {r.voucherNumber}
        </Link>
      ),
    },
    { key: "date", header: "Date", render: (r) => r.date },
    { key: "head", header: "Head", render: (r) => r.headName },
    {
      key: "payee",
      header: "Payee name",
      render: (r) =>
        r.staff
          ? `${r.payeeName} · ${r.staff.kind === "advance" ? "Advance" : `Salary ${r.staff.month}`}`
          : r.payeeName,
    },
    {
      key: "details",
      header: "Particulars / payment details",
      render: (r) => r.details || "-",
    },
    {
      key: "mode",
      header: "Payment mode",
      render: (r) => (r.mode === "bank" ? `Bank: ${r.bankName ?? ""}` : "Cash"),
    },
    {
      key: "amount",
      header: "Amount",
      align: "right",
      render: (r) => money(r.amountPaise),
    },
    { key: "by", header: "Approved by", render: (r) => r.approvedBy || "-" },
    {
      key: "remark",
      header: "Remark",
      render: (r) =>
        r.status === "reversed" ? (
          <Badge tone="danger">Reversed</Badge>
        ) : (
          r.remark || "-"
        ),
    },
  ];
  return (
    <div className="flex flex-col gap-4">
      <FilterBar>
        <Input
          label="Search"
          placeholder="Voucher no., payee, head"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </FilterBar>
      <Table
        columns={columns}
        rows={d?.rows}
        rowKey={(r) => r.id}
        loading={query.isPending}
        error={query.isError ? query.error.message : undefined}
        onRetry={() => void query.refetch()}
        emptyTitle="No payments yet"
        emptyDescription="A payment appears here after the Admin pays an approved voucher."
      />
      {d && d.total > 0 && (
        <Pagination
          page={page}
          pageSize={pageSize}
          total={d.total}
          onPageChange={setPage}
          onPageSizeChange={(n) => {
            setPageSize(n);
            setPage(1);
          }}
        />
      )}
    </div>
  );
}

/** Reversal requests: the Admin asks and approves (reason compulsory to reject); the Principal only looks. */
function RequestsTab({ isAdmin }) {
  const { notify } = useToast();
  const queryClient = useQueryClient();
  const [acting, setActing] = useState(null); // { id, decision }
  const [reason, setReason] = useState("");
  const query = useQuery({
    queryKey: ["expense-reversals"],
    queryFn: () => api("/api/expense-reversals"),
  });
  const decide = useMutation({
    mutationFn: () =>
      api(`/api/expense-reversals/${acting.id}/${acting.decision}`, {
        method: "POST",
        body: acting.decision === "reject" ? { reason } : {},
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["expense-reversals"] });
      await queryClient.invalidateQueries({ queryKey: ["vouchers"] });
      await queryClient.invalidateQueries({ queryKey: ["expense-payments"] });
      await queryClient.invalidateQueries({ queryKey: ["money"] });
      notify(
        acting.decision === "approve"
          ? "Reversal approved."
          : "Reversal rejected.",
        "success",
      );
      setActing(null);
    },
    onError: (e) => notify(errorText(e), "error"),
  });
  const tone = {
    requested: "warning",
    approved: "success",
    rejected: "danger",
  };
  const columns = [
    {
      key: "v",
      header: "Voucher no.",
      render: (r) => (
        <Link
          className="text-brand hover:underline"
          to={`/expense-vouchers/${r.voucherId}`}
        >
          {r.voucherNumber}
        </Link>
      ),
    },
    {
      key: "kind",
      header: "What",
      render: (r) =>
        r.kind === "payment" ? "Payment reversal" : "Voucher cancellation",
    },
    {
      key: "amount",
      header: "Amount",
      align: "right",
      render: (r) => money(r.amountPaise),
    },
    { key: "reason", header: "Reason", render: (r) => r.reason },
    { key: "by", header: "Asked by", render: (r) => r.requestedByName ?? "-" },
    {
      key: "status",
      header: "Status",
      render: (r) => (
        <Badge tone={tone[r.status]}>
          {r.status === "requested"
            ? "Waiting"
            : r.status === "approved"
              ? "Approved"
              : "Rejected"}
        </Badge>
      ),
    },
    {
      key: "act",
      header: "",
      render: (r) =>
        isAdmin && r.status === "requested" ? (
          <div className="flex gap-2">
            <Button
              onClick={() => {
                setReason("");
                setActing({ id: r.id, decision: "approve" });
              }}
            >
              Approve
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                setReason("");
                setActing({ id: r.id, decision: "reject" });
              }}
            >
              Reject
            </Button>
          </div>
        ) : null,
    },
  ];
  return (
    <>
      <Table
        columns={columns}
        rows={query.data?.rows}
        rowKey={(r) => r.id}
        loading={query.isPending}
        error={query.isError ? query.error.message : undefined}
        onRetry={() => void query.refetch()}
        emptyTitle="No reversal requests"
        emptyDescription="A wrong payment or voucher is corrected by a request with a reason. The Principal decides."
      />
      <ConfirmDialog
        open={!!acting}
        title={
          acting?.decision === "approve"
            ? "Approve this reversal?"
            : "Reject this reversal?"
        }
        description={
          acting?.decision === "approve"
            ? "The payment amount goes back to the account it was paid from. This cannot be undone."
            : "The payment stays as it is."
        }
        confirmLabel={acting?.decision === "approve" ? "Approve" : "Reject"}
        tone={acting?.decision === "approve" ? "primary" : "danger"}
        requireReason={acting?.decision === "reject"}
        onReasonChange={setReason}
        loading={decide.isPending}
        onConfirm={() => decide.mutate()}
        onCancel={() => setActing(null)}
      />
    </>
  );
}

/** Head | Vouchers amount | Payments | Balance due. Click a head to see only its vouchers. */
function HeadsOverview({ selected, onPick }) {
  const heads = useQuery({
    queryKey: ["expense-heads"],
    queryFn: () => api("/api/expense-heads"),
  });
  const summary = useQuery({
    queryKey: ["expense-heads", "summary"],
    queryFn: () => api("/api/expense-heads/summary"),
  });
  if (heads.isPending || summary.isPending)
    return <Spinner label="Loading heads" />;
  if (heads.isError || summary.isError)
    return (
      <p className="text-sm text-danger">
        {(heads.error ?? summary.error).message}
      </p>
    );
  const by = new Map(summary.data.heads.map((h) => [h.headId, h]));
  const rows = heads.data.heads
    .map((h) => ({ ...h, ...(by.get(h.id) ?? {}) }))
    .filter((h) => h.active || h.vouchersPaise > 0);
  if (rows.length === 0) return null;
  const sum = (k) => rows.reduce((n, r) => n + (r[k] ?? 0), 0);
  return (
    <div className="overflow-x-auto rounded-card border border-line bg-surface">
      <table className="w-full text-left text-sm">
        <thead className="bg-app text-xs uppercase text-ink-muted">
          <tr>
            <th className="px-4 py-2 font-medium">Head</th>
            <th className="px-4 py-2 text-right font-medium">
              Vouchers amount
            </th>
            <th className="px-4 py-2 text-right font-medium">Payments</th>
            <th className="px-4 py-2 text-right font-medium">Balance due</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((h) => (
            <tr key={h.id} className={selected === h.id ? "bg-brand/10" : ""}>
              <td className="px-4 py-2">
                <button
                  type="button"
                  aria-pressed={selected === h.id}
                  className="font-medium text-brand hover:underline"
                  onClick={() => onPick(selected === h.id ? "" : h.id)}
                >
                  {h.name}
                </button>
              </td>
              <td className="px-4 py-2 text-right">
                {money(h.vouchersPaise ?? 0)}
              </td>
              <td className="px-4 py-2 text-right">
                {money(h.paidPaise ?? 0)}
              </td>
              <td className="px-4 py-2 text-right">
                {money(h.balanceDuePaise ?? 0)}
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot className="bg-app font-medium">
          <tr>
            <td className="px-4 py-2">Total</td>
            <td className="px-4 py-2 text-right">
              {money(sum("vouchersPaise"))}
            </td>
            <td className="px-4 py-2 text-right">{money(sum("paidPaise"))}</td>
            <td className="px-4 py-2 text-right">
              {money(sum("balanceDuePaise"))}
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

/** Expense Vouchers page: the vouchers, and the reversal requests as a second section. */
export function ExpenseVouchers() {
  const { role } = useAuth();
  const isAdmin = role === "admin";
  const [tab, setTab] = useState("vouchers");
  const pending = useQuery({
    queryKey: ["money", "pending"],
    queryFn: () => api("/api/money/pending"),
    refetchInterval: 60_000,
  });
  const tabs = [
    ["vouchers", "Vouchers"],
    [
      "requests",
      `Reversal requests${pending.data?.reversals ? ` (${pending.data.reversals})` : ""}`,
    ],
  ];
  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Expense Vouchers">
        Every expense voucher, and requests to reverse a paid voucher.
      </PageHeader>
      <div role="tablist" className="flex flex-wrap gap-2 border-b border-line">
        {tabs.map(([key, label]) => (
          <button
            key={key}
            role="tab"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
            className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium ${tab === key ? "border-brand text-brand" : "border-transparent text-ink-muted hover:text-ink"}`}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === "vouchers" && <VouchersTab isAdmin={isAdmin} />}
      {tab === "requests" && <RequestsTab isAdmin={isAdmin} />}
    </div>
  );
}

/** Payments page: every payment made against vouchers, searchable. */
export function ExpensePayments() {
  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Payments">
        Money paid out against expense vouchers.
      </PageHeader>
      <PaymentsTab />
    </div>
  );
}
