import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  BILLING_MONTHS,
  CLASSES,
  classLabel,
  formatINR,
  paiseToRupeesString,
  rupeesToPaise,
} from "@erp/shared";
import { api, newIdempotencyKey } from "../api/client";
import { Icon, IconTile } from "../components/Icons";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Input,
  Select,
  Spinner,
  useToast,
} from "../components/ui";
import { errorText, parseRupees } from "../lib/rupees";

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];
function periodLabel(period) {
  if (period === "once") return "One time";
  if (period === "opening") return "Old fees";
  const [y, m] = period.split("-");
  return `${MONTHS[Number(m) - 1]} ${y}`;
}
/** Doodle shown before a student is chosen, so the screen is not blank. Drawn inline (no download). */
function FindStudentArt() {
  return (
    <div
      className="flex flex-col items-center gap-2 py-6 text-center"
      data-testid="find-student-art"
    >
      <svg
        width="260"
        height="150"
        viewBox="0 0 260 150"
        fill="none"
        aria-hidden="true"
      >
        <g
          stroke="currentColor"
          className="text-brand"
          strokeWidth="2"
          strokeLinecap="round"
        >
          <path d="M126 10v8M108 16l5 6M144 16l-5 6" opacity=".6" />
          <rect
            x="22"
            y="48"
            width="78"
            height="52"
            rx="8"
            transform="rotate(-6 22 48)"
            fill="#eef2ff"
            opacity=".8"
          />
          <rect
            x="160"
            y="48"
            width="78"
            height="52"
            rx="8"
            transform="rotate(6 238 48)"
            fill="#eef2ff"
            opacity=".8"
          />
          <rect x="70" y="36" width="120" height="86" rx="12" fill="#fff" />
          <rect x="82" y="50" width="34" height="34" rx="6" fill="#dbeafe" />
          <circle cx="99" cy="62" r="6" />
          <path d="M89 80c2-7 18-7 20 0" />
          <path d="M126 56h50M126 68h40M126 80h46" opacity=".6" />
          <path d="M82 100h96" opacity=".4" />
          <circle cx="170" cy="36" r="14" fill="#2563eb" stroke="none" />
          <path
            d="M162 35l8-4 8 4-8 4zM165 38v4c3 2 7 2 10 0v-4"
            stroke="#fff"
            strokeWidth="1.6"
          />
        </g>
      </svg>
      <p className="text-lg font-semibold text-ink">
        Find a student to get started
      </p>
      <p className="text-sm text-ink-muted">
        Fee details and payment options will appear here.
      </p>
      <div className="mt-1 flex flex-wrap justify-center gap-2 text-sm text-ink">
        {["Name", "Scholar No.", "Mobile"].map((t) => (
          <span
            key={t}
            className="rounded-full border border-line bg-app px-3 py-1"
          >
            {t}
          </span>
        ))}
      </div>
    </div>
  );
}

const paymentDateLabel = () =>
  new Date().toLocaleDateString("en-GB", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
  });

/** Cashier: find a student, pick School fees or Transport fees, enter amounts, take payment. */
export function CollectFee() {
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState(null);
  const [dismissed, setDismissed] = useState(false);
  const [kind, setKind] = useState("school");
  const [walkIn, setWalkIn] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setQ(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  // Fees Database / Student Fee Details open this screen with ?student=<id> already chosen.
  const [params] = useSearchParams();
  const preId = params.get("student");
  const pre = useQuery({
    queryKey: ["collect-student", preId],
    queryFn: () => api(`/api/students/${preId}`),
    enabled: !!preId,
    retry: false,
  });
  const student =
    picked ?? (!dismissed && pre.data?.status === "active" ? pre.data : null);

  const found = useQuery({
    queryKey: ["collect-search", q],
    queryFn: () =>
      api(`/api/students?status=active&pageSize=8&q=${encodeURIComponent(q)}`),
    enabled: q.length >= 2 && !student,
  });

  if (walkIn) return <WalkInCollect onBack={() => setWalkIn(false)} />;

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-4">
      <h1 className="flex items-center gap-3 text-2xl font-bold text-ink">
        <span className="text-brand">
          <Icon name="stack" size={28} />
        </span>
        Collect Fee
      </h1>
      {preId && pre.isError && (
        <p role="alert" className="text-center text-sm text-danger">
          That student could not be opened. Search for the student below.
        </p>
      )}
      {preId && pre.data && pre.data.status !== "active" && !student && (
        <p role="alert" className="text-center text-sm text-danger">
          {pre.data.name} is inactive, so fees cannot be collected.
        </p>
      )}

      {student ? (
        // Student details live ONLY here (not repeated in the payment panel) and stay in view.
        <div className="sticky top-0 z-20 flex flex-col gap-2 rounded-card border border-line bg-white p-3 shadow-card">
          <div className="flex flex-wrap items-center gap-3">
            <IconTile name="cap" box="h-10 w-10" size={20} />
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-center gap-2 text-base font-bold uppercase text-ink">
                {student.name}
                <Badge tone="success">Active</Badge>
              </p>
              <p className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-ink-muted">
                <span>Adm. No. {student.admissionNo}</span>
                <span>
                  Class {classLabel(student.classKey)}
                  {student.section ? ` - ${student.section}` : ""}
                </span>
                {student.fatherName && (
                  <span>Father: {student.fatherName}</span>
                )}
              </p>
            </div>
            <Button
              variant="secondary"
              onClick={() => {
                setPicked(null);
                setDismissed(true);
                setSearch("");
              }}
            >
              Change student
            </Button>
          </div>
          <div role="tablist" aria-label="Fee type" className="flex gap-2">
            {[
              ["school", "School Fees", "cap"],
              ["transport", "Transport Fees", "bus"],
            ].map(([k, label, icon]) => (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={kind === k}
                onClick={() => setKind(k)}
                className={`inline-flex min-h-9 items-center gap-2 rounded-lg px-4 text-sm font-semibold transition ${
                  kind === k
                    ? "bg-brand text-white shadow-glow"
                    : "border border-line bg-white text-ink hover:shadow-lift"
                }`}
              >
                <Icon name={icon} size={16} />
                {label}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <Card title="Student" center>
          <div className="mx-auto flex w-full max-w-xl flex-col gap-3 text-center">
            <Input
              label="Search student"
              placeholder="Name, father, mobile or scholar number"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              autoFocus
            />
            <div>
              <Button variant="secondary" onClick={() => setWalkIn(true)}>
                New student, not in the system
              </Button>
            </div>
            {q.length < 2 && (
              <>
                <p className="text-sm text-ink-muted">
                  Type at least 2 letters or digits.
                </p>
                <FindStudentArt />
              </>
            )}
            {found.isFetching && <Spinner label="Searching" />}
            {found.isError && (
              <ErrorState
                message={found.error.message}
                onRetry={() => found.refetch()}
              />
            )}
            {found.data && found.data.rows.length === 0 && (
              <EmptyState
                title="No active student found"
                description="Try another name or number."
              />
            )}
            {found.data && found.data.rows.length > 0 && (
              <ul className="divide-y divide-line rounded-card border border-line">
                {found.data.rows.map((s) => (
                  <li key={s.id}>
                    <button
                      type="button"
                      onClick={() => setPicked(s)}
                      className="flex w-full flex-wrap items-center justify-between gap-2 px-4 py-3 text-left hover:bg-app"
                    >
                      <span className="font-medium text-ink">
                        {s.name}{" "}
                        <span className="text-ink-muted">
                          · Sch. {s.admissionNo}
                        </span>
                      </span>
                      <span className="text-sm text-ink-muted">
                        {classLabel(s.classKey)}
                        {s.section ? `-${s.section}` : ""}
                        {s.fatherName ? ` · ${s.fatherName}` : ""}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Card>
      )}

      {student && (
        <CollectForm
          key={`${student.id}-${kind}`}
          student={student}
          kind={kind}
        />
      )}
    </div>
  );
}

function CollectForm({ student, kind }) {
  const { notify } = useToast();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const dues = useQuery({
    queryKey: ["dues", student.id, kind],
    queryFn: () => api(`/api/students/${student.id}/dues?kind=${kind}`),
  });
  // One key per open form: a double click or a retry can never make two receipts (rule 5).
  const keyRef = useRef(newIdempotencyKey());
  // null = "take the value the system worked out" (what is due today). Typing replaces it.
  const [f, setF] = useState({
    old: null,
    current: null,
    admission: null,
    form: null,
    tc: "",
    other: "",
    otherNote: "",
    late: null, // null = take the calculated late fee
    lateRemark: "",
    // How the parent pays. Cash and UPI / QR can both be on: that is a split receipt.
    useCash: true,
    cashAmt: null, // null = whatever is left after the typed amounts
    useUpi: false,
    upiParts: [{ amount: null, bankId: "", reference: "" }],
  });
  const [fieldErrors, setFieldErrors] = useState({});
  const set = (patch) => setF((p) => ({ ...p, ...patch }));

  const d = dues.data;
  const rem = d?.remaining ?? {};
  const oldHead = kind === "school" ? "old_fees" : "transport_old";
  const curHead = kind === "school" ? "tuition" : "transport";
  const lateCalc = d?.lateFeeCalculatedPaise ?? 0;

  // What is due today, per fee head: this is what the amount boxes start with.
  const dueTodayOf = (head) =>
    (d?.instalments ?? [])
      .filter((i) => i.isDue || i.isOverdue)
      .flatMap((i) => i.items ?? [])
      .filter((x) => x.head === head)
      .reduce((n, x) => n + x.due, 0);
  const rupees = (paise) =>
    paise > 0 ? paiseToRupeesString(paise).replace(/\.00$/, "") : "";
  const defaults = {
    old: rupees(rem[oldHead] ?? 0),
    current: rupees(dueTodayOf(curHead)),
    admission: rupees(rem.admission ?? 0),
    form: rupees(rem.form ?? 0),
    tc: "",
    other: "",
  };
  const eff = (key) => f[key] ?? defaults[key];

  // Amount boxes are typed in rupees. A bad box makes the total unknown and blocks Collect.
  const parse = (v) => {
    if (String(v).trim() === "") return { paise: 0 };
    try {
      const paise = rupeesToPaise(v);
      return paise < 0 ? { error: "Cannot be negative" } : { paise };
    } catch {
      return { error: "Enter a valid amount" };
    }
  };
  const p = {
    old: parse(eff("old")),
    current: parse(eff("current")),
    admission: parse(eff("admission")),
    form: parse(eff("form")),
    tc: parse(eff("tc")),
    other: parse(eff("other")),
    late: f.late === null ? { paise: lateCalc } : parse(f.late),
  };
  // Same checks the server makes, shown beside the box so nothing is refused after the click.
  const pendingOf = {
    old: rem[oldHead] ?? 0,
    current: rem[curHead] ?? 0,
    admission: rem.admission ?? 0,
    form: rem.form ?? 0,
  };
  for (const key of Object.keys(pendingOf))
    if (!p[key].error && p[key].paise > pendingOf[key])
      p[key] = {
        ...p[key],
        error: `More than pending (${formatINR(pendingOf[key], { hideZeroPaise: true })})`,
      };
  const oldStillPending = !p.old.error && pendingOf.old - p.old.paise > 0;
  if (oldStillPending)
    for (const key of ["current", "admission", "form"])
      if (!p[key].error && p[key].paise > 0)
        p[key] = { ...p[key], error: "Clear old fees first" };
  const bad = Object.values(p).some((x) => x.error);
  const lateWaived = p.late.error ? 0 : Math.max(0, lateCalc - p.late.paise);
  const total = bad
    ? null
    : p.old.paise +
      p.current.paise +
      p.admission.paise +
      p.form.paise +
      p.tc.paise +
      p.other.paise +
      p.late.paise;

  // ----- how it is paid -----
  // UPI / QR money lands in a bank account: the Cashier picks it (the Admin's default is preselected).
  const banks = useQuery({
    queryKey: ["banks", "options"],
    queryFn: () => api("/api/banks/options"),
    enabled: f.useUpi,
  });
  const bankList = banks.data?.banks ?? [];
  const defaultBank =
    bankList.find((b) => b.defaultForModes.includes("upi"))?.id || "";
  const setPart = (i, patch) =>
    set({
      upiParts: f.upiParts.map((u, j) => (j === i ? { ...u, ...patch } : u)),
    });
  // Every payment box: typed ones are fixed, the first untyped one takes what is left of the total.
  const boxes = [
    ...(f.useCash
      ? [{ key: "cash", typed: f.cashAmt === null ? null : parse(f.cashAmt) }]
      : []),
    ...(f.useUpi
      ? f.upiParts.map((u, i) => ({
          key: `u${i}`,
          typed: u.amount === null ? null : parse(u.amount),
        }))
      : []),
  ];
  const payBad = boxes.some((b) => b.typed?.error);
  const typedSum = boxes.reduce(
    (n, b) => n + (b.typed && !b.typed.error ? b.typed.paise : 0),
    0,
  );
  const autoKey = boxes.find((b) => !b.typed)?.key;
  const leftOver = total === null || payBad ? 0 : Math.max(0, total - typedSum);
  const amountOf = (key) => {
    const b = boxes.find((x) => x.key === key);
    if (!b) return 0;
    if (b.typed) return b.typed.error ? 0 : b.typed.paise;
    return key === autoKey ? leftOver : 0;
  };
  const shown = (key, typedText) =>
    typedText !== null ? typedText : rupees(amountOf(key));
  const cashPaise = f.useCash ? amountOf("cash") : 0;
  const upiRows = f.useUpi
    ? f.upiParts.map((u, i) => ({
        ...u,
        paise: amountOf(`u${i}`),
        bank: u.bankId || defaultBank,
      }))
    : [];
  const upiUsed = upiRows.filter((u) => u.paise > 0);
  const paidSum = cashPaise + upiRows.reduce((n, u) => n + u.paise, 0);
  const cashOnly = f.useCash && upiUsed.length === 0;
  // Cash alone may be more than the total (the parent hands a bigger note): that is "change".
  const diff = total === null || payBad ? null : paidSum - total;
  const change = cashOnly && diff !== null && diff > 0 ? diff : 0;
  const payMismatch = diff !== null && (cashOnly ? diff < 0 : diff !== 0);

  const missing =
    (!f.useCash &&
      !f.useUpi &&
      "Choose how the parent is paying: Cash, UPI / QR, or both.") ||
    (payBad && "Enter valid amounts in the payment boxes.") ||
    (total > 0 &&
      payMismatch &&
      (diff < 0
        ? `Payments are short by ${formatINR(-diff, { hideZeroPaise: true })}.`
        : `Payments are more than the total by ${formatINR(diff, { hideZeroPaise: true })}.`)) ||
    (upiUsed.some((u) => !u.bank) &&
      "Choose the bank account for each UPI / QR amount.") ||
    (upiUsed.some((u) => u.reference.trim().length < 4) &&
      "Enter the UPI / QR reference for each UPI / QR amount.") ||
    (lateWaived > 0 &&
      f.lateRemark.trim().length < 3 &&
      "Write the reason for reducing the late fee.") ||
    (p.other.paise > 0 &&
      f.otherNote.trim().length < 2 &&
      'Write what the "Other" fee is for.') ||
    null;
  const canSubmit = !bad && total > 0 && !missing;

  // The server gets the legacy single-mode shape when one payment pays it all, else payments[].
  const paymentBody = () => {
    if (upiUsed.length === 0) return { mode: "cash" };
    if (cashPaise === 0 && upiUsed.length === 1)
      return {
        mode: "upi",
        bankId: upiUsed[0].bank,
        reference: upiUsed[0].reference.trim(),
      };
    return {
      payments: [
        ...(cashPaise > 0 ? [{ mode: "cash", amountPaise: cashPaise }] : []),
        ...upiUsed.map((u) => ({
          mode: "upi",
          amountPaise: u.paise,
          bankId: u.bank,
          reference: u.reference.trim(),
        })),
      ],
    };
  };

  const collect = useMutation({
    mutationFn: () =>
      api("/api/receipts", {
        method: "POST",
        idempotencyKey: keyRef.current,
        body: {
          studentId: student.id,
          kind,
          ...paymentBody(),
          input: {
            oldPaise: p.old.paise,
            newPaise: p.current.paise,
            admissionPaise: p.admission.paise,
            formPaise: p.form.paise,
            tcPaise: p.tc.paise,
            otherPaise: p.other.paise,
            otherNote: p.other.paise > 0 ? f.otherNote.trim() : undefined,
            lateFeePaise: p.late.paise,
            lateFeeRemark: lateWaived > 0 ? f.lateRemark.trim() : undefined,
          },
        },
      }),
    onSuccess: async (receipt) => {
      await queryClient.invalidateQueries({ queryKey: ["dues"] });
      await queryClient.invalidateQueries({ queryKey: ["ledger"] });
      // WHY: Fees Database, dashboards, bank and cash balances and the receipts list must show this payment at once.
      await queryClient.invalidateQueries({ queryKey: ["fees-database"] });
      await queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      await queryClient.invalidateQueries({ queryKey: ["receipts"] });
      await queryClient.invalidateQueries({ queryKey: ["money"] });
      await queryClient.invalidateQueries({ queryKey: ["cashbook"] });
      await queryClient.invalidateQueries({ queryKey: ["fee-details"] });
      await queryClient.invalidateQueries({ queryKey: ["day-close"] });
      await queryClient.invalidateQueries({ queryKey: ["report"] });
      notify(`Receipt ${receipt.number} created.`, "success");
      navigate(`/receipts/${receipt.id}`, { state: { fresh: true } });
    },
    onError: (e) => {
      setFieldErrors(e.fields ?? {});
      // A refused payment saved nothing, so the next try may use a new key.
      if (e.status >= 400 && e.status < 500)
        keyRef.current = newIdempotencyKey();
      notify(
        `${e.message}${e.requestId ? ` (ref ${e.requestId})` : ""}`,
        "error",
      );
    },
  });

  if (dues.isPending) return <Spinner label="Loading dues" />;
  if (dues.isError)
    return (
      <ErrorState message={dues.error.message} onRetry={() => dues.refetch()} />
    );

  if (d && d.planPosted === false)
    return (
      <Card title="Fees not posted yet" center>
        <p className="text-sm text-ink-muted">
          This student has no fees posted for {d.fy}, so nothing can be
          collected. Fees are posted automatically every month, so the Admin
          should check this student's class and village and the fee chart
          (Dashboard shows what could not be priced).
        </p>
      </Card>
    );

  const nothingPending = !(
    rem[oldHead] ||
    rem[curHead] ||
    rem.admission ||
    rem.form
  );
  const amountBox = (key, label, icon, pending, extra = {}) => (
    <div className="flex items-start gap-3 rounded-xl border border-line bg-white p-3">
      <span className="mt-0.5 shrink-0 text-brand">
        <Icon name={icon} size={20} />
      </span>
      <div className="min-w-0 flex-1">
        <Input
          label={label}
          inputMode="decimal"
          placeholder="0"
          value={eff(key)}
          hint={
            pending !== undefined
              ? `Pending ${formatINR(pending, { hideZeroPaise: true })}`
              : undefined
          }
          error={p[key]?.error ?? fieldErrors[extra.field]}
          onChange={(e) => set({ [key]: e.target.value })}
        />
      </div>
    </div>
  );
  const bankOptions = [
    {
      value: "",
      label: banks.isPending
        ? "Loading banks..."
        : bankList.length
          ? "Choose a bank"
          : "No bank account yet. Ask the Admin to add one.",
    },
    ...bankList.map((b) => ({
      value: b.id,
      label: `${b.name}${b.last4 ? ` ••••${b.last4}` : ""}`,
    })),
  ];

  // Month rows: the school session, June to March. Months with no fee posted say so.
  const rows = monthRows(d.instalments, d.fy, d.asOf);
  const totalPending = rows.reduce(
    (n, i) => n + (i.notPosted ? 0 : (i.due ?? 0)),
    0,
  );
  const paymentDate = paymentDateLabel();

  // How THIS payment is divided over the months: the same oldest-first order the server uses.
  const takeByPeriod = new Map();
  for (const [head, paise] of [
    [oldHead, p.old.paise],
    [curHead, p.current.paise],
    ["admission", p.admission.paise],
    ["form", p.form.paise],
  ]) {
    let left = paise ?? 0;
    for (const inst of d.instalments)
      for (const item of inst.items ?? []) {
        if (item.head !== head || item.due <= 0 || left <= 0) continue;
        const take = Math.min(item.due, left);
        takeByPeriod.set(
          inst.period,
          (takeByPeriod.get(inst.period) ?? 0) + take,
        );
        left -= take;
      }
  }
  const collectedHeads = bad
    ? 0
    : p.old.paise + p.current.paise + p.admission.paise + p.form.paise;
  const duesAfter = Math.max(
    0,
    Object.values(pendingOf).reduce((n, v) => n + v, 0) - collectedHeads,
  );

  return (
    <div className="grid items-stretch gap-4 lg:grid-cols-[minmax(0,1fr)_480px]">
      <div className="flex min-w-0 flex-col">
        <Card
          className="flex h-full flex-col"
          icon="calendar"
          title="Fee Schedule"
          subtitle={`${kind === "school" ? "School fees" : "Transport fees"} · all 10 months, June to March`}
          actions={
            kind === "transport" && !student.usesTransport && !rem[oldHead] ? (
              <Badge tone="warning">Student does not use the bus</Badge>
            ) : null
          }
        >
          {rows.length === 0 ? (
            <EmptyState
              title="No fees posted"
              description="No fees are posted for this student in this year. The Admin posts the fee plan from the student's profile."
            />
          ) : (
            <div className="mb-4 overflow-x-auto rounded-xl border border-line">
              <table className="w-full text-left text-sm">
                <thead className="bg-blue-200 text-xs uppercase text-blue-800">
                  <tr>
                    <th className="px-4 py-2 font-medium">Month</th>
                    <th className="px-4 py-2 font-medium">Due date</th>
                    <th className="px-4 py-2 text-right font-medium">
                      Pending
                    </th>
                    <th className="px-4 py-2 text-right font-medium">
                      Paying now
                    </th>
                    <th className="px-4 py-2 text-right font-medium">
                      Left after
                    </th>
                    <th className="px-4 py-2 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {rows.map((i) => (
                    <tr
                      key={`${i.dueDate ?? ""}-${i.period}`}
                      className={i.notPosted ? "text-ink-muted" : ""}
                    >
                      <td className="whitespace-nowrap px-4 py-2">
                        {periodLabel(i.period)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2">
                        {i.dueDate ?? "-"}
                      </td>
                      <td className="px-4 py-2 text-right">
                        {i.notPosted
                          ? "-"
                          : formatINR(i.due, { hideZeroPaise: true })}
                      </td>
                      <td className="px-4 py-2 text-right font-medium text-brand">
                        {takeByPeriod.get(i.period)
                          ? money(takeByPeriod.get(i.period))
                          : "-"}
                      </td>
                      <td className="px-4 py-2 text-right">
                        {i.notPosted
                          ? "-"
                          : money(i.due - (takeByPeriod.get(i.period) ?? 0))}
                      </td>
                      <td className="px-4 py-2">
                        {i.notPosted ? (
                          <Badge>
                            {i.past ? "No fee posted" : "Not due yet"}
                          </Badge>
                        ) : i.due === 0 ? (
                          <Badge tone="success">Paid</Badge>
                        ) : i.isOverdue ? (
                          <Badge tone="danger">Overdue</Badge>
                        ) : i.isDue ? (
                          <Badge tone="warning">Due</Badge>
                        ) : (
                          <Badge>Not due yet</Badge>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {rows.length > 0 && (
            <div className="mt-auto flex flex-wrap items-center gap-x-8 gap-y-3 rounded-xl bg-blue-100 px-4 py-3">
              <div>
                <p className="text-xs text-ink-muted">
                  Total pending (whole year)
                </p>
                <p className="text-xl font-bold text-ink">
                  {money(totalPending)}
                </p>
              </div>
              <div>
                <p className="text-xs text-ink-muted">Due till today</p>
                <p className="text-xl font-bold text-ink">
                  {money(d.dueNowPaise ?? 0)}
                </p>
              </div>
              <div>
                <p className="text-xs text-ink-muted">Collecting now</p>
                <p className="text-xl font-bold text-brand">
                  {total === null ? "-" : money(total)}
                </p>
              </div>
            </div>
          )}
          {nothingPending && rows.length > 0 && (
            <p className="mt-3 text-sm text-ink-muted">
              Everything posted for this year is paid.
            </p>
          )}
        </Card>
      </div>

      <div className="min-w-0">
        <Card className="h-full">
          <div className="flex flex-col gap-3 border-b border-line pb-4">
            <div className="flex items-center gap-3">
              <IconTile name="card" box="h-12 w-12" size={26} />
              <h2 className="whitespace-nowrap text-xl font-bold text-ink">
                Collect &amp; Pay
              </h2>
            </div>
            <div className="grid grid-cols-2 divide-x divide-line">
              <div className="flex items-center gap-2.5 pr-3">
                <span className="text-ink-muted">
                  <Icon name="receipt" size={24} />
                </span>
                <div className="min-w-0">
                  <p className="text-xs text-ink-muted">Receipt No.</p>
                  <p className="truncate text-sm font-bold text-ink">
                    {d.nextReceiptNumber ?? "-"}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2.5 pl-4">
                <span className="text-ink-muted">
                  <Icon name="calendar" size={24} />
                </span>
                <div className="min-w-0">
                  <p className="text-xs text-ink-muted">Payment Date</p>
                  <p className="text-sm font-bold text-ink">{paymentDate}</p>
                </div>
              </div>
            </div>
          </div>

          <div className="mt-4 flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-lg font-bold text-ink">Fee Details</h3>
              <p className="rounded-lg bg-blue-100 px-3 py-1.5 text-base font-bold text-brand">
                Total to collect:{" "}
                {total === null
                  ? "-"
                  : formatINR(total, { hideZeroPaise: true })}
              </p>
            </div>

            <div className="grid grid-cols-1 items-start gap-3 min-[420px]:grid-cols-2">
              {amountBox(
                "current",
                kind === "school" ? "Tuition fees (₹)" : "Transport fees (₹)",
                kind === "school" ? "cap" : "bus",
                rem[curHead] ?? 0,
                { field: "newPaise" },
              )}
              {amountBox(
                "old",
                kind === "school" ? "Old fees (₹)" : "Old transport fees (₹)",
                "coins",
                rem[oldHead] ?? 0,
                { field: "oldPaise" },
              )}
              {kind === "school" && (
                <>
                  {amountBox("form", "Form fees (₹)", "doc", rem.form ?? 0, {
                    field: "formPaise",
                  })}
                  {amountBox(
                    "admission",
                    "Admission fees (₹)",
                    "bookmark",
                    rem.admission ?? 0,
                    {
                      field: "admissionPaise",
                    },
                  )}
                  {amountBox("tc", "T.C. fees (₹)", "gear", undefined, {
                    field: "tcPaise",
                  })}
                  {amountBox("other", "Other fees (₹)", "grid", undefined, {
                    field: "otherPaise",
                  })}
                </>
              )}
            </div>
            {kind === "school" && p.other.paise > 0 && (
              <Input
                label="Other: what is it for?"
                required
                value={f.otherNote}
                error={fieldErrors.otherNote}
                onChange={(e) => set({ otherNote: e.target.value })}
              />
            )}
            {lateCalc > 0 && (
              <div className="grid grid-cols-1 items-start gap-3 min-[420px]:grid-cols-2">
                <div className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-100/60 p-3">
                  <span className="mt-0.5 shrink-0 text-danger">
                    <Icon name="clock" size={20} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <Input
                      label="Late fee to charge (₹)"
                      inputMode="decimal"
                      hint={`Calculated ${formatINR(lateCalc, { hideZeroPaise: true })}`}
                      value={
                        f.late === null ? paiseToRupeesString(lateCalc) : f.late
                      }
                      error={p.late.error ?? fieldErrors.lateFeePaise}
                      onChange={(e) => set({ late: e.target.value })}
                    />
                  </div>
                </div>
                {lateWaived > 0 && (
                  <div className="flex items-start gap-3 rounded-xl border border-blue-200 bg-blue-100/60 p-3">
                    <span className="mt-0.5 shrink-0 text-brand">
                      <Icon name="tag" size={20} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <Input
                        label="Reason for reducing"
                        required
                        value={f.lateRemark}
                        error={fieldErrors.lateFeeRemark}
                        onChange={(e) => set({ lateRemark: e.target.value })}
                      />
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="border-t border-line pt-4">
              <h3 className="text-lg font-bold text-ink">Payment Mode</h3>
              <p className="mb-3 text-sm text-ink-muted">
                Select one or more payment modes
              </p>
              <div className="divide-y divide-line rounded-xl border border-line bg-white">
                <div className="flex flex-wrap items-center gap-3 p-3">
                  <label className="flex min-w-28 items-center gap-3 text-base font-semibold text-ink">
                    <input
                      type="checkbox"
                      aria-label="Cash"
                      checked={f.useCash}
                      onChange={() =>
                        set({ useCash: !f.useCash, cashAmt: null })
                      }
                      className="h-5 w-5 accent-brand"
                    />
                    <span className="text-brand">
                      <Icon name="cash" size={22} />
                    </span>
                    Cash
                  </label>
                  {f.useCash && (
                    <input
                      aria-label="Cash amount (₹)"
                      inputMode="decimal"
                      placeholder="₹ 0"
                      value={shown("cash", f.cashAmt)}
                      onChange={(e) => set({ cashAmt: e.target.value })}
                      className={`${FIELD} w-36`}
                    />
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-3 p-3">
                  <label className="flex min-w-28 items-center gap-3 text-base font-semibold text-ink">
                    <input
                      type="checkbox"
                      aria-label="UPI / QR"
                      checked={f.useUpi}
                      onChange={() => set({ useUpi: !f.useUpi })}
                      className="h-5 w-5 accent-brand"
                    />
                    <span className="text-brand">
                      <Icon name="qr" size={22} />
                    </span>
                    UPI / QR
                  </label>
                  {f.useUpi && (
                    <div className="flex min-w-0 flex-1 flex-wrap items-end gap-2">
                      <select
                        aria-label="Bank account"
                        value={f.upiParts[0].bankId || defaultBank}
                        onChange={(e) => setPart(0, { bankId: e.target.value })}
                        className={`${FIELD} w-32`}
                      >
                        {bankOptions.map((o) => (
                          <option key={o.value} value={o.value}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                      <input
                        aria-label="Bank amount (₹)"
                        inputMode="decimal"
                        placeholder="₹ 0"
                        value={shown("u0", f.upiParts[0].amount)}
                        onChange={(e) => setPart(0, { amount: e.target.value })}
                        className={`${FIELD} w-28`}
                      />
                      <div className="min-w-32 flex-1">
                        <label
                          htmlFor="upi-ref"
                          className="block text-[10px] font-semibold uppercase tracking-wide text-ink-muted"
                        >
                          UPI / QR reference no.
                        </label>
                        <input
                          id="upi-ref"
                          value={f.upiParts[0].reference}
                          onChange={(e) =>
                            setPart(0, { reference: e.target.value })
                          }
                          className={`${FIELD} w-full`}
                        />
                      </div>
                    </div>
                  )}
                </div>
              </div>
              {boxes.some((b) => b.typed?.error) && (
                <p role="alert" className="mt-2 text-xs text-danger">
                  Enter a valid amount in the payment boxes.
                </p>
              )}
            </div>

            <p
              className={`flex items-center justify-center gap-2 rounded-xl px-3 py-3 text-lg font-bold ${
                total > 0 && payMismatch
                  ? "bg-red-100 text-danger"
                  : "bg-green-100 text-success"
              }`}
            >
              <Icon name="check" size={22} />
              Received: {money(paidSum)}
            </p>
            {total > 0 && diff !== null && payMismatch && (
              <p
                role="status"
                className="-mt-2 text-sm font-medium text-danger"
              >
                {diff < 0
                  ? `${money(-diff)} still missing.`
                  : `${money(diff)} extra.`}
              </p>
            )}
            {change > 0 && (
              <p
                role="status"
                className="-mt-2 text-sm font-medium text-success"
              >
                Change to return: {money(change)}
              </p>
            )}

            <Button
              className="w-full"
              loading={collect.isPending}
              disabled={!canSubmit}
              onClick={() => collect.mutate()}
            >
              {total
                ? `Collect ${money(total)} & Generate Receipt`
                : "Collect & Generate Receipt"}
            </Button>
            {missing && total > 0 && (
              <p className="text-xs text-danger">{missing}</p>
            )}

            <dl
              aria-label="Payment summary"
              className="flex flex-wrap items-baseline gap-x-4 gap-y-1 rounded-lg border border-line bg-app px-3 py-2 text-xs"
            >
              {[
                ["Payable", total ?? 0],
                ["Cash", cashPaise],
                ["Online", paidSum - cashPaise],
                ["Received", paidSum],
                ["Balance", Math.max(0, (total ?? 0) - paidSum)],
              ].map(([k, v]) => (
                <div key={k} className="flex items-baseline gap-1">
                  <dt className="text-ink-muted">{k}</dt>
                  <dd className="font-semibold text-ink">{money(v)}</dd>
                </div>
              ))}
            </dl>

            <p className="rounded-xl bg-green-100 px-3 py-3 text-center text-lg font-bold text-success">
              <span className="text-danger">DUES:- </span>
              {student.name}
              <span className="text-ink"> : {money(duesAfter)}</span>
              <span className="block text-xs font-normal text-ink-muted">
                pending after this payment
              </span>
            </p>
          </div>
        </Card>
      </div>
    </div>
  );
}

const money = (n) => formatINR(n, { hideZeroPaise: true });
const CLASS_OPTIONS = [
  { value: "", label: "Choose class" },
  ...CLASSES.map((c) => ({ value: c.key, label: c.label })),
];
const rupees = (p) => (p > 0 ? String(p / 100) : "");
const FIELD =
  "min-h-10 rounded-lg border border-line bg-white px-3 text-sm text-ink placeholder:text-ink-muted focus:border-brand";

/**
 * Collect & Pay for a NEW child who is not in the system yet (no scholar number).
 * It uses the New Admissions form, so nothing is duplicated: step 1 saves the form (the system
 * gives the form number), step 2 takes the form / admission fee on it. The Admin is reminded
 * (bell + dashboard) until the child is admitted; admitting links the receipts to a student.
 * Two idempotency keys: a retry never makes a second form or a second receipt.
 */
export function WalkInCollect({ onBack }) {
  const { notify } = useToast();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const formKey = useRef(newIdempotencyKey());
  const payKey = useRef(newIdempotencyKey());
  const [f, setF] = useState({
    name: "",
    classKey: "",
    fatherName: "",
    contactNo: "",
    address: "",
  });
  const [created, setCreated] = useState(null); // the saved admission form, once step 1 is done
  const [fields, setFields] = useState({});
  const [formFee, setFormFee] = useState("");
  const [admFee, setAdmFee] = useState("");
  const [useCash, setUseCash] = useState(true);
  const [useUpi, setUseUpi] = useState(false);
  const [cashAmt, setCashAmt] = useState("");
  const [bankId, setBankId] = useState("");
  const [reference, setReference] = useState("");
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));

  const banks = useQuery({
    queryKey: ["banks", "options"],
    queryFn: () => api("/api/banks/options"),
    enabled: !!created,
  });
  const bankList = banks.data?.banks ?? [];
  const bank =
    bankId || bankList.find((b) => b.defaultForModes.includes("upi"))?.id || "";

  const detailsOk =
    f.name.trim().length >= 2 &&
    f.classKey &&
    f.contactNo.trim().length >= 10 &&
    f.address.trim().length >= 3;

  const makeForm = useMutation({
    mutationFn: () =>
      api("/api/admissions", {
        method: "POST",
        idempotencyKey: formKey.current,
        body: {
          name: f.name.trim(),
          classKey: f.classKey,
          contactNo: f.contactNo.trim(),
          address: f.address.trim(),
          ...(f.fatherName.trim() ? { fatherName: f.fatherName.trim() } : {}),
        },
      }),
    onSuccess: (a) => {
      setCreated(a);
      setFormFee(rupees(a.dues.form.leftPaise));
      setAdmFee(rupees(a.dues.admission.leftPaise));
      setFields({});
    },
    onError: (e) => {
      setFields(e.fields ?? {});
      if (e.status >= 400 && e.status < 500)
        formKey.current = newIdempotencyKey();
      notify(errorText(e), "error");
    },
  });

  const fp = parseRupees(formFee);
  const ap = parseRupees(admFee);
  const total = (fp.paise ?? 0) + (ap.paise ?? 0);
  const cp = parseRupees(cashAmt);
  // Cash only -> all cash. UPI only -> all UPI. Both -> the cashier types the cash, UPI is the rest.
  const cash = useCash ? (useUpi ? (cp.paise ?? 0) : total) : 0;
  const upi = useUpi ? total - cash : 0;
  const bothOk = !(useCash && useUpi) || (cash > 0 && upi > 0);
  const ready =
    !!created &&
    !fp.error &&
    !ap.error &&
    total > 0 &&
    (useCash || useUpi) &&
    bothOk &&
    (!useUpi || (reference.trim().length >= 4 && !!bank));

  const pay = useMutation({
    mutationFn: () =>
      api(`/api/admissions/${created.id}/receipts`, {
        method: "POST",
        idempotencyKey: payKey.current,
        body: {
          input: {
            formPaise: fp.paise || undefined,
            admissionPaise: ap.paise || undefined,
          },
          ...(useCash && !useUpi ? { mode: "cash" } : {}),
          ...(!useCash && useUpi
            ? { mode: "upi", bankId: bank, reference: reference.trim() }
            : {}),
          ...(useCash && useUpi
            ? {
                payments: [
                  { mode: "cash", amountPaise: cash },
                  {
                    mode: "upi",
                    amountPaise: upi,
                    bankId: bank,
                    reference: reference.trim(),
                  },
                ],
              }
            : {}),
        },
      }),
    onSuccess: async (out) => {
      await queryClient.invalidateQueries();
      notify(
        `Receipt ${out.receipt.number} made. The Admin will link this child.`,
        "success",
      );
      navigate(`/receipts/${out.receipt.id}`);
    },
    onError: (e) => {
      setFields(e.fields ?? {});
      if (e.status >= 400 && e.status < 500)
        payKey.current = newIdempotencyKey();
      notify(errorText(e), "error");
    },
  });

  const locked = !!created;
  return (
    <Card
      title="Collect & Pay"
      subtitle="New student, not in the system yet"
      actions={
        <Button
          variant="secondary"
          onClick={onBack}
          disabled={pay.isPending || makeForm.isPending}
        >
          Back to search
        </Button>
      }
    >
      <div className="mx-auto flex max-w-2xl flex-col gap-5">
        <section aria-label="Student details" className="flex flex-col gap-3">
          <h3 className="text-sm font-semibold text-ink">Student Details</h3>
          <div className="grid grid-cols-1 items-start gap-3 min-[420px]:grid-cols-2">
            <Input
              label="Student name"
              value={f.name}
              disabled={locked}
              error={fields.name}
              onChange={set("name")}
            />
            <Input
              label="Form no."
              value={created?.formNo ?? "Auto generated"}
              disabled
              readOnly
              onChange={() => {}}
            />
            <Select
              label="Class"
              options={CLASS_OPTIONS}
              value={f.classKey}
              disabled={locked}
              error={fields.classKey}
              onChange={set("classKey")}
            />
            <Input
              label="Father's name"
              value={f.fatherName}
              disabled={locked}
              onChange={set("fatherName")}
            />
            <Input
              label="Contact no."
              inputMode="tel"
              value={f.contactNo}
              disabled={locked}
              error={fields.contactNo}
              onChange={set("contactNo")}
            />
            <Input
              label="Address"
              value={f.address}
              disabled={locked}
              error={fields.address}
              onChange={set("address")}
            />
          </div>
          <p className="text-sm text-ink-muted">
            The scholar number is given by the Admin when the child is admitted.
            Until then the receipt carries the form number.
          </p>
          {!locked && (
            <div>
              <Button
                disabled={!detailsOk}
                loading={makeForm.isPending}
                onClick={() => makeForm.mutate()}
              >
                Save details and continue
              </Button>
            </div>
          )}
        </section>

        {locked && (
          <>
            <section aria-label="Fee details" className="flex flex-col gap-3">
              <h3 className="text-sm font-semibold text-ink">Fee Details</h3>
              <div className="grid grid-cols-1 items-start gap-3 min-[420px]:grid-cols-2">
                <Input
                  label="Form fee (₹)"
                  inputMode="decimal"
                  value={formFee}
                  error={fp.error ?? fields.formPaise}
                  onChange={(e) => setFormFee(e.target.value)}
                />
                <Input
                  label="Admission fee (₹)"
                  inputMode="decimal"
                  value={admFee}
                  error={ap.error ?? fields.admissionPaise}
                  onChange={(e) => setAdmFee(e.target.value)}
                />
              </div>
              <p className="rounded-xl bg-blue-200 px-4 py-3 text-2xl font-bold text-brand">
                Total to collect: {money(total)}
              </p>
            </section>
            <section aria-label="Payment mode" className="flex flex-col gap-3">
              <h3 className="text-sm font-semibold text-ink">
                Payment Mode{" "}
                <span className="font-normal text-ink-muted">
                  (pick one, or both)
                </span>
              </h3>
              <div className="grid grid-cols-1 items-start gap-3 min-[420px]:grid-cols-2">
                <div className="flex flex-col gap-2 rounded-xl border border-line p-3">
                  <label className="flex items-center gap-2 text-sm font-semibold">
                    <input
                      type="checkbox"
                      checked={useCash}
                      onChange={(e) => setUseCash(e.target.checked)}
                    />
                    Cash
                  </label>
                  {useCash && useUpi && (
                    <Input
                      label="Cash amount (₹)"
                      inputMode="decimal"
                      value={cashAmt}
                      error={cp.error}
                      onChange={(e) => setCashAmt(e.target.value)}
                    />
                  )}
                </div>
                <div className="flex flex-col gap-2 rounded-xl border border-line p-3">
                  <label className="flex items-center gap-2 text-sm font-semibold">
                    <input
                      type="checkbox"
                      checked={useUpi}
                      onChange={(e) => setUseUpi(e.target.checked)}
                    />
                    UPI / QR
                  </label>
                  {useUpi && (
                    <>
                      {banks.isPending && <Spinner label="Loading banks" />}
                      <Select
                        label="Bank account"
                        options={[
                          { value: "", label: "Choose" },
                          ...bankList.map((b) => ({
                            value: b.id,
                            label: b.name,
                          })),
                        ]}
                        value={bank}
                        error={fields.bankId}
                        onChange={(e) => setBankId(e.target.value)}
                      />
                      <Input
                        label="UPI / QR reference"
                        value={reference}
                        error={fields.reference}
                        onChange={(e) => setReference(e.target.value)}
                      />
                      <p className="text-sm text-ink-muted">
                        Online amount: {money(upi)}
                      </p>
                    </>
                  )}
                </div>
              </div>
            </section>
            <Button
              disabled={!ready}
              loading={pay.isPending}
              onClick={() => pay.mutate()}
            >
              Collect {money(total)} and make receipt
            </Button>
          </>
        )}
      </div>
    </Card>
  );
}

/**
 * Month rows for the dues table: the 10 session months, June to March, for school and transport.
 * A month with no fee posted is "Not due yet" when it is still to come and "No fee posted" when it has passed.
 */
function monthRows(instalments, fy, asOf) {
  if (!/^\d{4}-\d{2}$/.test(fy ?? "")) return instalments;
  const start = Number(fy.slice(0, 4));
  const byPeriod = new Map(instalments.map((i) => [i.period, i]));
  const nowPeriod = /^\d{4}-\d{2}/.test(asOf ?? "") ? asOf.slice(0, 7) : null;
  const rows = [];
  for (const month of BILLING_MONTHS) {
    const year = month >= 4 ? start : start + 1; // June..December, then January..March
    const period = `${year}-${String(month).padStart(2, "0")}`;
    rows.push(
      byPeriod.get(period) ?? {
        period,
        notPosted: true,
        past: nowPeriod !== null && period < nowPeriod,
      },
    );
  }
  // Old-fee / one-time rows stay visible too.
  const extra = instalments.filter(
    (i) => !rows.some((r) => r.period === i.period),
  );
  return [...extra, ...rows];
}
