import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  BILLING_MONTHS,
  activeClasses,
  HEAD_LABEL,
  classLabel,
  formatINR,
  monthYearLabel,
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
import { dateText } from "../lib/dates";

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
  const [hit, setHit] = useState(0); // the highlighted search result (arrow keys), Enter picks it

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
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-2 lg:h-[calc(100dvh-8rem)]">
      <h1 className="flex items-center gap-2 text-2xl font-semibold text-ink">
        <span className="text-brand">
          <Icon name="stack" size={24} />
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
        <div className="sticky top-0 z-20 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-card border border-line bg-white px-3 py-1.5">
          <IconTile name="cap" box="h-8 w-8" size={16} />
          <div className="min-w-0 flex-1">
            <p className="flex flex-wrap items-center gap-2 text-sm font-bold uppercase text-ink">
              {student.name}
              <Badge tone="success">Active</Badge>
            </p>
            <p className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-ink-muted">
              <span>Adm. No. {student.admissionNo}</span>
              <span>
                Class {classLabel(student.classKey)}
                {student.section ? ` - ${student.section}` : ""}
              </span>
              {student.fatherName && <span>Father: {student.fatherName}</span>}
            </p>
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
                className={`inline-flex min-h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition ${
                  kind === k
                    ? "bg-brand text-white"
                    : "border border-line bg-white text-ink hover:bg-app"
                }`}
              >
                <Icon name={icon} size={14} />
                {label}
              </button>
            ))}
          </div>
          <Button
            variant="plain"
            className="!min-h-8 !px-3 text-xs"
            onClick={() => {
              setPicked(null);
              setDismissed(true);
              setSearch("");
            }}
          >
            Change student
          </Button>
        </div>
      ) : (
        <Card title="Student" center>
          <div className="mx-auto flex w-full max-w-xl flex-col gap-3 text-center">
            <Input
              label="Search student"
              placeholder="Name, father, mobile or scholar number"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setHit(0);
              }}
              onKeyDown={(e) => {
                const rows = found.data?.rows ?? [];
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  setHit((h) => Math.min(h + 1, rows.length - 1));
                } else if (e.key === "ArrowUp") {
                  e.preventDefault();
                  setHit((h) => Math.max(h - 1, 0));
                } else if (e.key === "Enter" && rows[hit]) {
                  e.preventDefault();
                  setPicked(rows[hit]);
                }
              }}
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
                {found.data.rows.map((s, i) => (
                  <li key={s.id}>
                    <button
                      type="button"
                      onClick={() => setPicked(s)}
                      aria-current={i === hit ? "true" : undefined}
                      className={`flex w-full flex-wrap items-center justify-between gap-2 px-4 py-3 text-left hover:bg-app ${
                        i === hit ? "bg-blue-50" : ""
                      }`}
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

      {student && <FeeSummaryRow studentId={student.id} />}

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

const OLD_HEADS = ["old_fees", "transport_old"];

/**
 * Receivable / paid / due of one module's posted AND priced-upcoming months, split into "old"
 * (old fees heads) and the current fees. Receivable = fee minus concession. All figures come from
 * the server's dues answer; nothing is worked out from guesses here.
 */
export function summariseDues(d) {
  const zero = () => ({ receivable: 0, paid: 0, due: 0 });
  const old = zero();
  const cur = zero();
  for (const inst of d?.instalments ?? [])
    for (const it of inst.items ?? []) {
      const t = OLD_HEADS.includes(it.head) ? old : cur;
      t.receivable += (it.amount ?? 0) - (it.concession ?? 0);
      t.paid += it.paid ?? 0;
      t.due += it.due ?? 0;
    }
  for (const u of d?.upcoming ?? []) {
    cur.receivable += u.amountPaise;
    cur.due += u.amountPaise;
  }
  return { old, cur };
}

function SummaryCell({ label, t, testId }) {
  return (
    <div
      data-testid={testId}
      className="flex min-w-0 flex-col gap-0.5 px-3 py-1"
    >
      <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
        {label}
      </p>
      <p className="flex flex-wrap gap-x-3 text-xs text-ink">
        <span>
          Receivable <b className="tabular-nums">{money(t.receivable)}</b>
        </span>
        <span>
          Paid <b className="tabular-nums text-success">{money(t.paid)}</b>
        </span>
        <span>
          Due{" "}
          <b
            className={`tabular-nums ${t.due > 0 ? "text-danger" : "text-success"}`}
          >
            {money(t.due)}
          </b>
        </span>
      </p>
    </div>
  );
}

/** One row under the student details: Old | School | Transport (only when the student uses the bus). */
function FeeSummaryRow({ studentId }) {
  const school = useQuery({
    queryKey: ["dues", studentId, "school"],
    queryFn: () => api(`/api/students/${studentId}/dues?kind=school`),
  });
  const transport = useQuery({
    queryKey: ["dues", studentId, "transport"],
    queryFn: () => api(`/api/students/${studentId}/dues?kind=transport`),
  });
  if (school.isPending || transport.isPending)
    return (
      <div className="rounded-card border border-line bg-white px-3 py-2 text-xs text-ink-muted">
        Loading fee summary…
      </div>
    );
  if (school.isError || transport.isError)
    return (
      <div
        role="alert"
        className="flex items-center justify-between gap-2 rounded-card border border-line bg-white px-3 py-2 text-xs text-danger"
      >
        The fee summary could not be loaded.
        <Button
          variant="plain"
          className="!min-h-7 !px-2 text-xs"
          onClick={() => {
            void school.refetch();
            void transport.refetch();
          }}
        >
          Try again
        </Button>
      </div>
    );
  if (school.data.planPosted === false && transport.data.planPosted === false)
    return null; // nothing posted: the "Fees not posted yet" card below says so
  const s = summariseDues(school.data);
  const t = summariseDues(transport.data);
  // old fees of school and transport together
  const old = {
    receivable: s.old.receivable + t.old.receivable,
    paid: s.old.paid + t.old.paid,
    due: s.old.due + t.old.due,
  };
  const usesBus =
    school.data.student?.usesTransport ||
    t.cur.receivable > 0 ||
    t.cur.paid > 0;
  return (
    <div
      data-testid="fee-summary"
      aria-label="Fee summary"
      className="grid divide-line rounded-card border border-line bg-white py-1 sm:grid-flow-col sm:auto-cols-fr sm:divide-x"
    >
      <SummaryCell label="Old fees" t={old} testId="summary-old" />
      <SummaryCell label="School fees" t={s.cur} testId="summary-school" />
      {usesBus && (
        <SummaryCell
          label="Transport fees"
          t={t.cur}
          testId="summary-transport"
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
    lateWaive: "", // rupees of the late fee the Cashier waives ("" = none)
    lateRemark: "", // the reason: compulsory when something is waived
    // How the parent pays. Cash and UPI / QR can both be on: that is a split receipt.
    useCash: true,
    cashAmt: null, // null = whatever is left after the typed amounts
    useUpi: false,
    upiParts: [{ amount: null, bankId: "", reference: "" }],
  });
  const [fieldErrors, setFieldErrors] = useState({});
  const set = (patch) => setF((p) => ({ ...p, ...patch }));

  const d = dues.data;
  // The school may rename a standard head; until then the screen keeps its usual wording.
  const nameOf = (head, usual) =>
    d?.headLabels?.[head] && d.headLabels[head] !== HEAD_LABEL[head]
      ? d.headLabels[head]
      : usual;
  const rem = d?.remaining ?? {};
  const oldHead = kind === "school" ? "old_fees" : "transport_old";
  const curHead = kind === "school" ? "tuition" : "transport";
  // Months not posted yet (priced from the fee chart): they can be paid in advance.
  const upcoming = d?.upcoming ?? [];
  const upcomingTotal = upcoming.reduce((n, u) => n + u.amountPaise, 0);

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
  // The school's own heads on this receipt: one box each (switched-off heads only while unpaid).
  const ownHeads = (d?.customHeads ?? []).filter(
    (h) => h.active || (rem[h.key] ?? 0) > 0,
  );
  for (const h of ownHeads) defaults[h.key] = rupees(dueTodayOf(h.key));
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
    ...Object.fromEntries(ownHeads.map((h) => [h.key, parse(eff(h.key))])),
  };
  // Same checks the server makes, shown beside the box so nothing is refused after the click.
  const pendingOf = {
    old: rem[oldHead] ?? 0,
    current: (rem[curHead] ?? 0) + upcomingTotal,
    admission: rem.admission ?? 0,
    form: rem.form ?? 0,
    ...Object.fromEntries(ownHeads.map((h) => [h.key, rem[h.key] ?? 0])),
  };
  for (const key of Object.keys(pendingOf))
    if (!p[key].error && p[key].paise > pendingOf[key])
      p[key] = {
        ...p[key],
        error: `More than pending (${formatINR(pendingOf[key], { hideZeroPaise: true })})`,
      };
  const oldStillPending = !p.old.error && pendingOf.old - p.old.paise > 0;
  if (oldStillPending)
    for (const key of [
      "current",
      "admission",
      "form",
      ...ownHeads.map((h) => h.key),
    ])
      if (!p[key].error && p[key].paise > 0)
        p[key] = { ...p[key], error: "Clear old fees first" };
  const bad = Object.values(p).some((x) => x.error);
  // Late fee: the server adds it to any receipt that pays new fees; it can only be waived.
  const lateOwed = d?.lateFees?.totalPaise ?? 0;
  const paysNewFees =
    !bad &&
    p.current.paise +
      p.admission.paise +
      p.form.paise +
      ownHeads.reduce((n, h) => n + p[h.key].paise, 0) >
      0;
  const lateApplies = paysNewFees && lateOwed > 0;
  const waive = parse(f.lateWaive);
  if (!waive.error && waive.paise > lateOwed)
    waive.error = `More than the late fee (${formatINR(lateOwed, { hideZeroPaise: true })})`;
  const lateWaived = lateApplies && !waive.error ? waive.paise : 0;
  const lateCharged = lateApplies ? lateOwed - lateWaived : 0;
  const total =
    bad || (lateApplies && waive.error)
      ? null
      : lateCharged +
        p.old.paise +
        p.current.paise +
        p.admission.paise +
        p.form.paise +
        p.tc.paise +
        p.other.paise +
        ownHeads.reduce((n, h) => n + p[h.key].paise, 0);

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
    (p.other.paise > 0 &&
      f.otherNote.trim().length < 2 &&
      'Write what the "Other" fee is for.') ||
    (lateWaived > 0 &&
      f.lateRemark.trim().length < 5 &&
      "Write a valid reason (at least 5 letters) for waiving the late fee.") ||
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
            lateFeeWaivePaise: lateWaived > 0 ? lateWaived : undefined,
            lateFeeRemark: lateWaived > 0 ? f.lateRemark.trim() : undefined,
            extra: ownHeads.some((h) => p[h.key].paise > 0)
              ? Object.fromEntries(
                  ownHeads
                    .filter((h) => p[h.key].paise > 0)
                    .map((h) => [h.key, p[h.key].paise]),
                )
              : undefined,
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
      await queryClient.invalidateQueries({ queryKey: ["report"] });
      notify(`Receipt ${receipt.number} created.`, "success");
      navigate(`/receipts/${receipt.id}`, { state: { fresh: true } });
    },
    onError: (e) => {
      // Keys like "input.newPaise" are stored as "newPaise" so the box with the problem lights up.
      setFieldErrors(
        Object.fromEntries(
          Object.entries(e.fields ?? {}).map(([k, m]) => [fieldKey(k), m]),
        ),
      );
      focusFirstField(e.fields);
      // A refused payment saved nothing, so the next try may use a new key.
      if (e.status >= 400 && e.status < 500)
        keyRef.current = newIdempotencyKey();
      notify(fieldsText(e), "error");
    },
  });

  if (dues.isPending) return <Spinner label="Loading dues" />;
  if (dues.isError)
    return (
      <ErrorState message={dues.error.message} onRetry={() => dues.refetch()} />
    );

  // B9: the server refuses a payment while an older year with dues is still open.
  if (d?.olderDues?.length)
    return (
      <Card title="Close the old year first" center>
        <p role="alert" className="text-sm text-danger">
          {d.olderDues
            .map(
              (o) =>
                `${formatINR(o.duePaise, { hideZeroPaise: true })} of ${o.fy}`,
            )
            .join(", ")}{" "}
          is unpaid and that year is not closed. Nothing can be collected from
          this student until the Admin closes it (Session page). The unpaid
          amount then shows here as Old Fees.
        </p>
      </Card>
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
    rem.form ||
    ownHeads.some((h) => rem[h.key]) ||
    upcomingTotal
  );
  // One small box: icon, label with its "Pending" hint on the same line, and a short input.
  const amountBox = (key, label, icon, pending, extra = {}) => {
    const err = p[key]?.error ?? fieldErrors[extra.field];
    return (
      <div className="flex items-start gap-2 rounded-md border border-line/70 bg-white px-2 py-0.5">
        <span className="mt-0.5 shrink-0 text-brand">
          <Icon name={icon} size={16} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-2">
            <label
              htmlFor={`fee-${key}`}
              className="truncate text-[11px] font-medium text-ink"
            >
              {label}
            </label>
            {(extra.hint ?? pending !== undefined) && (
              <span className="shrink-0 text-[10px] text-ink-muted">
                {extra.hint ??
                  `Pending ${formatINR(pending, { hideZeroPaise: true })}`}
              </span>
            )}
          </div>
          <input
            id={`fee-${key}`}
            inputMode="decimal"
            placeholder="0"
            value={extra.value ?? eff(key)}
            aria-invalid={err ? true : undefined}
            onChange={(e) =>
              (extra.onChange ?? ((v) => set({ [key]: v })))(e.target.value)
            }
            className={`${FIELD} max-md:!min-h-10 md:!min-h-7 w-full !px-2 !text-[13px] ${err ? "border-danger" : ""}`}
          />
          {err && (
            <p role="alert" className="text-[10px] text-danger">
              {err}
            </p>
          )}
        </div>
      </div>
    );
  };
  const bankOptions = [
    {
      value: "",
      label: banks.isLoading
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
  const rows = monthRows(
    d.instalments,
    d.fy,
    d.asOf,
    upcoming,
    d.billingMonths,
  );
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
    ...ownHeads.map((h) => [h.key, p[h.key].paise]),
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
    if (head === curHead)
      for (const u of upcoming) {
        if (left <= 0) break;
        const take = Math.min(u.amountPaise, left);
        takeByPeriod.set(u.period, (takeByPeriod.get(u.period) ?? 0) + take);
        left -= take;
      }
  }
  const collectedHeads = bad
    ? 0
    : p.old.paise +
      p.current.paise +
      p.admission.paise +
      p.form.paise +
      ownHeads.reduce((n, h) => n + p[h.key].paise, 0);
  const duesAfter = Math.max(
    0,
    Object.values(pendingOf).reduce((n, v) => n + v, 0) - collectedHeads,
  );

  return (
    <div className="grid items-stretch gap-2 lg:min-h-0 lg:flex-1 lg:grid-cols-[minmax(0,1fr)_480px]">
      <div className="flex min-h-0 min-w-0 flex-col">
        <Card
          padding="p-3"
          className="flex h-full min-h-0 flex-col"
          icon="calendar"
          title={
            kind === "school" ? "School fee schedule" : "Transport fee schedule"
          }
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
            <div className="min-h-0 flex-1 overflow-auto">
              <table className="w-full border-collapse text-left text-sm tabular-nums">
                <thead className="sticky top-0 bg-white text-[11px] uppercase tracking-wide text-ink-muted">
                  <tr className="border-b border-line">
                    <th className="px-2 py-1.5 font-semibold">Month</th>
                    <th className="px-2 py-1.5 font-semibold">Payment date</th>
                    <th className="px-2 py-1.5 text-right font-semibold">
                      Pending
                    </th>
                    <th className="px-2 py-1.5 text-right font-semibold">
                      Paying now
                    </th>
                    <th className="px-2 py-1.5 text-right font-semibold">
                      Left after
                    </th>
                    <th className="px-2 py-1.5 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((i) => {
                    const take = takeByPeriod.get(i.period) ?? 0;
                    return (
                      <tr
                        key={`${i.dueDate ?? ""}-${i.period}`}
                        className="border-b border-line/50 last:border-0"
                      >
                        <td className="whitespace-nowrap px-2 py-1 font-medium text-ink">
                          {periodLabel(i.period)}
                        </td>
                        <td className="whitespace-nowrap px-2 py-1 text-ink-muted">
                          {d.paidOn?.[i.period]
                            ? dateText(d.paidOn[i.period])
                            : "-"}
                        </td>
                        <td className="px-2 py-1 text-right">
                          {i.notPosted ? "-" : money(i.due)}
                        </td>
                        <td className="px-2 py-1 text-right font-semibold text-brand">
                          {take ? money(take) : "-"}
                        </td>
                        <td className="px-2 py-1 text-right">
                          {i.notPosted ? "-" : money(i.due - take)}
                        </td>
                        <td className="whitespace-nowrap px-2 py-1 text-xs font-medium">
                          {i.notPosted ? (
                            <span className="text-ink-muted">
                              {i.past ? "No fee posted" : "Not due yet"}
                            </span>
                          ) : i.due === 0 ? (
                            <span className="text-success">Paid</span>
                          ) : i.isOverdue ? (
                            <span className="text-danger">Overdue</span>
                          ) : i.isDue ? (
                            <span className="text-warning">Due</span>
                          ) : (
                            <span className="text-ink-muted">Not due yet</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot className="sticky bottom-0 bg-app text-sm font-semibold text-ink">
                  <tr className="border-t border-line">
                    <td className="px-2 py-1.5" colSpan={2}>
                      Total
                      <span className="ml-2 text-xs font-normal text-ink-muted">
                        due till today {money(d.dueNowPaise ?? 0)}
                      </span>
                    </td>
                    <td className="px-2 py-1.5 text-right">
                      {money(totalPending)}
                    </td>
                    <td className="px-2 py-1.5 text-right text-brand">
                      {money(
                        [...takeByPeriod.values()].reduce((n, v) => n + v, 0),
                      )}
                    </td>
                    <td className="px-2 py-1.5 text-right">
                      {money(
                        totalPending -
                          [...takeByPeriod.values()].reduce((n, v) => n + v, 0),
                      )}
                    </td>
                    <td />
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
          {nothingPending && rows.length > 0 && (
            <p className="mt-2 text-sm text-ink-muted">
              Everything posted for this year is paid.
            </p>
          )}
        </Card>
      </div>

      <div className="min-w-0 lg:min-h-0">
        <Card
          padding="p-3"
          className="flex h-full min-h-0 flex-col lg:overflow-y-auto"
        >
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line pb-1.5">
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <IconTile name="card" box="h-8 w-8" size={16} />
              <h2 className="whitespace-nowrap text-base font-bold text-ink">
                Collect &amp; Pay
              </h2>
            </div>
            <div className="flex items-center gap-4 text-xs">
              <div>
                <p className="text-[10px] text-ink-muted">Receipt No.</p>
                <p className="font-bold text-ink">
                  {d.nextReceiptNumber ?? "-"}
                </p>
              </div>
              <div className="border-l border-line pl-4">
                <p className="text-[10px] text-ink-muted">Payment Date</p>
                <p className="font-bold text-ink">{paymentDate}</p>
              </div>
            </div>
          </div>

          <div className="mt-1.5 flex flex-col gap-1">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-ink">Fee Details</h3>
              <p className="rounded-md bg-blue-100 px-2 py-1 text-sm font-bold text-brand-dark">
                Total to collect:{" "}
                {total === null
                  ? "-"
                  : formatINR(total, { hideZeroPaise: true })}
              </p>
            </div>

            <div className="grid grid-cols-1 items-start gap-2 min-[400px]:grid-cols-2">
              {amountBox(
                "current",
                `${nameOf(kind === "school" ? "tuition" : "transport", kind === "school" ? "Tuition fees" : "Transport fees")} (₹)`,
                kind === "school" ? "cap" : "bus",
                pendingOf.current,
                { field: "newPaise" },
              )}
              {amountBox(
                "old",
                kind === "school" ? "Old fees (₹)" : "Old transport fees (₹)",
                "coins",
                rem[oldHead] ?? 0,
                { field: "oldPaise" },
              )}
              {ownHeads.map((h) =>
                amountBox(h.key, `${h.label} (₹)`, "grid", rem[h.key] ?? 0, {
                  field: `extra.${h.key}`,
                }),
              )}
              {kind === "school" && (
                <>
                  {amountBox(
                    "form",
                    `${nameOf("form", "Form fees")} (₹)`,
                    "doc",
                    rem.form ?? 0,
                    {
                      field: "formPaise",
                    },
                  )}
                  {amountBox(
                    "admission",
                    `${nameOf("admission", "Admission fees")} (₹)`,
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
              <div className="rounded-lg border border-line bg-white px-2 py-1.5">
                <label
                  htmlFor="other-note"
                  className="block text-[11px] font-medium text-ink"
                >
                  Other: what is it for? <span className="text-danger">*</span>
                </label>
                <input
                  id="other-note"
                  value={f.otherNote}
                  onChange={(e) => set({ otherNote: e.target.value })}
                  className={`${FIELD} max-md:!min-h-10 md:!min-h-8 w-full !px-2`}
                />
                {fieldErrors.otherNote && (
                  <p role="alert" className="text-[10px] text-danger">
                    {fieldErrors.otherNote}
                  </p>
                )}
              </div>
            )}

            {lateOwed > 0 && (
              <div
                role="group"
                aria-label="Late fee"
                className="flex flex-col gap-1 rounded-md border border-amber-300 bg-amber-50 p-2 text-xs"
              >
                <p className="font-semibold text-ink">
                  Late fee: {formatINR(lateOwed, { hideZeroPaise: true })}{" "}
                  <span className="font-normal text-ink-muted">
                    ({d.lateFees.items.length} unpaid month
                    {d.lateFees.items.length > 1 ? "s" : ""}:{" "}
                    {d.lateFees.items
                      .map((i) => monthYearLabel(i.period))
                      .join(", ")}
                    )
                  </span>
                </p>
                {lateApplies ? (
                  <>
                    <p className="text-ink-muted">
                      It is added to this receipt. To waive some or all of it,
                      write the amount and a valid reason.
                    </p>
                    <div className="grid grid-cols-1 gap-2 min-[400px]:grid-cols-2">
                      <Input
                        label="Waive (₹)"
                        inputMode="decimal"
                        value={f.lateWaive}
                        error={waive.error}
                        onChange={(e) => set({ lateWaive: e.target.value })}
                      />
                      <Input
                        label="Reason for waiver"
                        value={f.lateRemark}
                        disabled={lateWaived === 0}
                        onChange={(e) => set({ lateRemark: e.target.value })}
                      />
                    </div>
                  </>
                ) : (
                  <p className="text-ink-muted">
                    It is added when you collect{" "}
                    {kind === "school" ? "tuition" : "transport"} fees.
                  </p>
                )}
              </div>
            )}

            <h3 className="mt-0.5 border-t border-line pt-1.5 text-sm font-bold text-ink">
              Payment Mode{" "}
              <span className="text-xs font-normal text-ink-muted">
                (select one or more)
              </span>
            </h3>
            <div className="divide-y divide-line/60 rounded-md border border-line/70 bg-white">
              <div className="flex flex-wrap items-center gap-2 px-2 py-1 sm:flex-nowrap">
                <label className="flex w-28 shrink-0 items-center gap-2 whitespace-nowrap text-sm font-semibold text-ink">
                  <input
                    type="checkbox"
                    aria-label="Cash"
                    checked={f.useCash}
                    onChange={() => set({ useCash: !f.useCash, cashAmt: null })}
                    className="h-4 w-4 accent-brand"
                  />
                  <span className="text-brand">
                    <Icon name="cash" size={16} />
                  </span>
                  Cash
                </label>
                <input
                  id="pay-cash"
                  aria-label="Cash amount (₹)"
                  inputMode="decimal"
                  placeholder="₹ Amount"
                  disabled={!f.useCash}
                  value={f.useCash ? shown("cash", f.cashAmt) : ""}
                  onChange={(e) => set({ cashAmt: e.target.value })}
                  className={`${FIELD} max-md:!min-h-10 md:!min-h-7 w-28 !px-2 disabled:bg-app`}
                />
              </div>
              <div className="flex flex-wrap items-center gap-2 px-2 py-1 sm:flex-nowrap">
                <label className="flex w-28 shrink-0 items-center gap-2 whitespace-nowrap text-sm font-semibold text-ink">
                  <input
                    type="checkbox"
                    aria-label="UPI / QR"
                    checked={f.useUpi}
                    onChange={() => set({ useUpi: !f.useUpi })}
                    className="h-4 w-4 accent-brand"
                  />
                  <span className="text-brand">
                    <Icon name="qr" size={16} />
                  </span>
                  UPI / QR
                </label>
                <select
                  id="upi-bank"
                  aria-label="Bank account"
                  disabled={!f.useUpi}
                  value={f.upiParts[0].bankId || defaultBank}
                  onChange={(e) => setPart(0, { bankId: e.target.value })}
                  className={`${FIELD} max-md:!min-h-10 md:!min-h-7 w-28 min-w-0 !px-1 disabled:bg-app`}
                >
                  {bankOptions.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
                <input
                  id="upi-amount"
                  aria-label="Bank amount (₹)"
                  inputMode="decimal"
                  placeholder="₹ Amount"
                  disabled={!f.useUpi}
                  value={f.useUpi ? shown("u0", f.upiParts[0].amount) : ""}
                  onChange={(e) => setPart(0, { amount: e.target.value })}
                  className={`${FIELD} max-md:!min-h-10 md:!min-h-7 w-24 !px-2 disabled:bg-app`}
                />
                <input
                  id="upi-ref"
                  aria-label="UPI / QR reference no."
                  placeholder="UPI / QR reference no."
                  disabled={!f.useUpi}
                  value={f.upiParts[0].reference}
                  onChange={(e) => setPart(0, { reference: e.target.value })}
                  className={`${FIELD} max-md:!min-h-10 md:!min-h-7 min-w-0 flex-1 !px-2 disabled:bg-app`}
                />
              </div>
            </div>
            {["mode", "reference", "bankId", "amountPaise", "payments"].some(
              (k) => fieldErrors[k],
            ) && (
              <p role="alert" className="text-xs text-danger">
                {["mode", "reference", "bankId", "amountPaise", "payments"]
                  .filter((k) => fieldErrors[k])
                  .map((k) => `${fieldLabel(k)} - ${fieldErrors[k]}`)
                  .join("; ")}
              </p>
            )}
            {boxes.some((b) => b.typed?.error) && (
              <p role="alert" className="text-xs text-danger">
                Enter a valid amount in the payment boxes.
              </p>
            )}

            <div
              className={`flex items-center justify-between gap-2 rounded-lg px-3 py-1.5 text-sm font-bold ${
                total > 0 && payMismatch
                  ? "bg-red-100 text-danger"
                  : "bg-green-100 text-success"
              }`}
            >
              <span className="flex items-center gap-2">
                <Icon name="check" size={16} />
                Received: {money(paidSum)}
              </span>
              {total > 0 && diff !== null && payMismatch && (
                <span role="status" className="text-xs font-medium">
                  {diff < 0
                    ? `${money(-diff)} still missing.`
                    : `${money(diff)} extra.`}
                </span>
              )}
              {change > 0 && (
                <span role="status" className="text-xs font-medium">
                  Change to return: {money(change)}
                </span>
              )}
            </div>

            {/* On a phone the Collect button stays at the bottom of the screen while the form scrolls. */}
            <div className="max-md:sticky max-md:bottom-0 max-md:z-10 max-md:-mx-5 max-md:border-t max-md:border-line max-md:bg-white max-md:px-5 max-md:py-3">
              <Button
                variant="solid"
                className="w-full max-md:!min-h-11 md:!min-h-9"
                loading={collect.isPending}
                disabled={!canSubmit}
                onClick={() => collect.mutate()}
              >
                {total
                  ? `Collect ${money(total)} & Generate Receipt`
                  : "Collect & Generate Receipt"}
              </Button>
            </div>
            {missing && total > 0 && (
              <p className="text-xs text-danger">{missing}</p>
            )}

            <p className="rounded-md bg-green-100 px-3 py-0.5 text-center text-sm font-semibold text-ink">
              Dues after payment:{" "}
              <span className="text-success">{money(duesAfter)}</span>
            </p>
          </div>
        </Card>
      </div>
    </div>
  );
}

const money = (n) => formatINR(n, { hideZeroPaise: true });

// Names for the server's field keys, so a refused form says WHERE the problem is.
const FIELD_LABELS = {
  oldPaise: "Old fees",
  newPaise: "Tuition / transport fees",
  admissionPaise: "Admission fees",
  formPaise: "Form fees",
  tcPaise: "T.C. fees",
  otherPaise: "Other fees",
  otherNote: "Other: what is it for",
  studentId: "Student",
  kind: "Fee type",
  mode: "Payment mode",
  reference: "UPI / QR reference",
  bankId: "Bank account",
  name: "Child name",
  classKey: "Class",
  contactNo: "Contact no.",
  address: "Address",
  fatherName: "Father's name",
};
/** "input.newPaise" -> "newPaise"; "payments.0.reference" -> "reference". */
const fieldKey = (k) =>
  k.replace(/^input\./, "").replace(/^payments\.\d+\./, "");
const fieldLabel = (k) =>
  k.startsWith("payments.") && k.endsWith("amountPaise")
    ? "Payment amount"
    : (FIELD_LABELS[fieldKey(k)] ??
      (fieldKey(k).startsWith("extra.") ? "Extra fee head" : k));
/** The refused fields as one readable sentence: "Please correct: Old fees: ...; Bank account: ...". */
function fieldsText(e) {
  const entries = Object.entries(e.fields ?? {});
  if (entries.length === 0) return errorText(e);
  return `Please correct: ${entries.map(([k, m]) => `${fieldLabel(k)} - ${m}`).join("; ")}`;
}
const FIELD_IDS = {
  newPaise: "fee-current",
  oldPaise: "fee-old",
  admissionPaise: "fee-admission",
  formPaise: "fee-form",
  tcPaise: "fee-tc",
  otherPaise: "fee-other",
  otherNote: "other-note",
  reference: "upi-ref",
  bankId: "upi-bank",
  amountPaise: "upi-amount",
  name: "wi-name",
  classKey: "wi-class",
  contactNo: "wi-contact",
  address: "wi-address",
};
/** Move the cursor to the first refused field so the cashier sees where the problem is. */
function focusFirstField(fields) {
  for (const k of Object.keys(fields ?? {})) {
    const key = fieldKey(k);
    // The school's own heads: "extra.x_lab" -> the box "fee-x_lab".
    const el = document.getElementById(
      key.startsWith("extra.") ? `fee-${key.slice(6)}` : (FIELD_IDS[key] ?? ""),
    );
    if (el) {
      el.focus();
      return;
    }
  }
}

const classOptions = () => [
  { value: "", label: "Choose class" },
  ...activeClasses().map((c) => ({ value: c.key, label: c.label })),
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
              id="wi-name"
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
              id="wi-class"
              label="Class"
              options={classOptions()}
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
              id="wi-contact"
              label="Contact no."
              inputMode="tel"
              value={f.contactNo}
              disabled={locked}
              error={fields.contactNo}
              onChange={set("contactNo")}
            />
            <Input
              id="wi-address"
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
              <p className="rounded-md bg-blue-200 px-4 py-3 text-2xl font-bold text-brand">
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
                <div className="flex flex-col gap-2 rounded-md border border-line p-3">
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
                <div className="flex flex-col gap-2 rounded-md border border-line p-3">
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
                      {banks.isLoading && <Spinner label="Loading banks" />}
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
 * Month rows for the dues table: the school's fee months (default: the 10 months, June to March), for school and transport.
 * A month with no fee posted is "Not due yet" when it is still to come and "No fee posted" when it has passed.
 */
function monthRows(
  instalments,
  fy,
  asOf,
  upcoming = [],
  months = BILLING_MONTHS,
) {
  if (!/^\d{4}-\d{2}$/.test(fy ?? "")) return instalments;
  const start = Number(fy.slice(0, 4));
  const byPeriod = new Map(instalments.map((i) => [i.period, i]));
  // Not posted yet, but priced: shown with their amount (paid in advance they get posted).
  const projected = new Map(
    upcoming.map((u) => [
      u.period,
      {
        period: u.period,
        dueDate: u.dueDate,
        due: u.amountPaise,
        projected: true,
      },
    ]),
  );
  const nowPeriod = /^\d{4}-\d{2}/.test(asOf ?? "") ? asOf.slice(0, 7) : null;
  const rows = [];
  for (const month of months ?? BILLING_MONTHS) {
    const year = month >= 4 ? start : start + 1; // April..December, then January..March
    const period = `${year}-${String(month).padStart(2, "0")}`;
    rows.push(
      byPeriod.get(period) ??
        projected.get(period) ?? {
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
