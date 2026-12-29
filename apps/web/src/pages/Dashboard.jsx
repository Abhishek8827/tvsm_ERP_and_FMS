import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { can, classLabel, formatINR } from "@erp/shared";
import { api } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { dateText } from "../lib/dates";
import { errorText } from "../lib/rupees";
import { useState } from "react";
import {
  Badge,
  Card,
  EmptyState,
  ErrorState,
  Select,
  Spinner,
  StatCard,
  PageHeader,
} from "../components/ui";
import { BackupReminder } from "../components/BackupReminder";
import { Icon, IconTile } from "../components/Icons";
/**
 * Step 1 dashboard intentionally shows NO business numbers: there is no data yet, and rule 1
 * forbids placeholders. The only live information is the API/database health from /api/health.
 * Real dashboards (collection, dues, approvals) arrive with their steps.
 */
const money = (p) => formatINR(p ?? 0, { hideZeroPaise: true });

const STRENGTH_STATUS = [
  { value: "active", label: "Active" },
  { value: "inactive", label: "Inactive" },
  { value: "all", label: "All" },
];

/** Mini table: how many students are in each class, for active / inactive / all students. */
function ClassStrength() {
  const [status, setStatus] = useState("active");
  const q = useQuery({
    queryKey: ["dashboard", "class-strength", status],
    queryFn: () => api(`/api/dashboard/class-strength?status=${status}`),
    retry: false,
  });
  return (
    <Card
      title="Class strength"
      icon="users"
      subtitle={q.data ? `${q.data.totalStudents} students` : undefined}
      actions={
        <Select
          label="Show"
          options={STRENGTH_STATUS}
          value={status}
          onChange={(e) => setStatus(e.target.value)}
        />
      }
    >
      {q.isPending && <Spinner label="Loading class strength" />}
      {q.isError && (
        <ErrorState
          message={errorText(q.error)}
          onRetry={() => void q.refetch()}
        />
      )}
      {q.data &&
        (q.data.rows.length === 0 ? (
          <p className="text-sm text-ink-muted">
            No {status === "all" ? "" : status} students.
          </p>
        ) : (
          <div className="overflow-hidden rounded-md border border-line">
            <table className="w-full text-left text-sm">
              <thead className="bg-blue-200 text-xs font-semibold uppercase tracking-wide text-blue-800">
                <tr>
                  <th className="px-3 py-2.5">
                    <span className="inline-flex items-center gap-2">
                      <Icon name="cap" size={18} /> Class
                    </span>
                  </th>
                  <th className="px-3 py-2.5 text-right">
                    <span className="inline-flex items-center gap-2">
                      <Icon name="users" size={18} /> Students
                    </span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {q.data.rows.map((c) => (
                  <tr key={c.classKey} className="even:bg-slate-200/60">
                    <td className="px-3 py-1.5">
                      <span className="inline-block rounded-full bg-blue-200 px-3 py-0.5 text-xs font-semibold text-blue-800">
                        {classLabel(c.classKey)}
                      </span>
                    </td>
                    <td className="px-3 py-1.5 text-right font-semibold tabular-nums text-ink">
                      {c.students}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-blue-100">
                  <td className="px-3 py-2.5 font-semibold text-blue-800">
                    <span className="inline-flex items-center gap-2">
                      <Icon name="layers" size={20} /> Total
                    </span>
                  </td>
                  <td className="px-3 py-2 text-right">
                    <span className="inline-block rounded-full bg-brand px-4 py-1 font-semibold tabular-nums text-white">
                      {q.data.totalStudents}
                    </span>
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        ))}
    </Card>
  );
}

/** One "waiting" row: big count, caption and a link to where the decision is made. */
function WaitingRow({ icon, label, count, caption, to }) {
  const { role } = useAuth();
  const Wrap = role === "admin" ? Link : "div"; // the Principal only looks: no Approvals page for them
  return (
    <Wrap
      {...(role === "admin" ? { to } : {})}
      className="glass flex items-center gap-3 rounded-md p-3 transition hover:bg-blue-50/60"
    >
      <IconTile name={icon} box="h-10 w-10" size={20} />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-ink">{label}</p>
        <p className="text-xs text-ink-muted">{caption}</p>
      </div>
      <p className="text-2xl font-semibold text-ink">{count}</p>
      {role === "admin" && (
        <Icon name="chevron" size={18} className="text-slate-400" />
      )}
    </Wrap>
  );
}

/** One kind of fee (School or Bus): a vertical label on the left, then four figures that add up. */
function FeeRow({ label, tone, t }) {
  const bar = tone === "teal" ? "bg-teal-600" : "bg-brand";
  return (
    <div
      className="flex overflow-hidden rounded-card shadow-card"
      data-testid={`fees-${label.toLowerCase()}`}
    >
      <div
        className={`flex w-6 shrink-0 items-center justify-center ${bar} text-white`}
        aria-hidden="true"
      >
        <span className="text-[10px] font-bold uppercase tracking-widest [writing-mode:vertical-rl] rotate-180">
          {label}
        </span>
      </div>
      <div className="grid flex-1 gap-3 bg-white/70 p-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label={`${label}: billed (till today)`}
          value={money(t.billedPaise)}
        />
        <StatCard
          label={`${label}: collected`}
          value={money(t.paidPaise)}
          caption={`Rebate ${money(t.rebatePaise)}`}
        />
        <StatCard
          label={`${label}: due till today`}
          value={money(t.dueNowPaise)}
          caption={`Overdue ${money(t.overduePaise)}`}
        />
        <StatCard
          label={`${label}: not yet due`}
          value={money(t.notYetDuePaise)}
        />
      </div>
    </div>
  );
}

/** Cash | Online | Total for one kind of fee, each as its own small box. */
function CashOnlineTotal({ label, t, testId }) {
  return (
    <div
      className="rounded-card bg-white/70 p-3 shadow-card"
      data-testid={testId}
    >
      <p className="mb-2 text-sm font-semibold text-ink">{label}</p>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(10rem,1fr))] gap-2">
        <StatCard label="Cash" value={money(t.cashPaise)} />
        <StatCard label="Online" value={money(t.onlinePaise)} />
        <StatCard label="Total" value={money(t.totalPaise)} />
      </div>
    </div>
  );
}

/**
 * Today's fee collection, live: School and Bus apart (Cash / Online / Total), then the overall
 * row. Cancelled receipts are left out. It asks the server again every 10 seconds, so a payment
 * taken at any counter shows up here without reloading the page.
 */
function CollectionCard() {
  const q = useQuery({
    queryKey: ["dashboard", "collection"],
    queryFn: () => api("/api/dashboard/collection"),
    refetchInterval: 10_000,
    retry: false,
  });
  return (
    <Card title="Fee Collection" subtitle="TODAY, LIVE">
      {q.isPending && <Spinner label="Loading today's collection" />}
      {q.isError && (
        <ErrorState
          message={errorText(q.error)}
          onRetry={() => void q.refetch()}
        />
      )}
      {q.data && (
        <div className="flex flex-col gap-3" data-testid="collection-card">
          <div className="grid gap-3 xl:grid-cols-2">
            <CashOnlineTotal
              label="School Fees"
              t={q.data.school}
              testId="coll-school"
            />
            <CashOnlineTotal
              label="Bus Fees"
              t={q.data.bus}
              testId="coll-bus"
            />
          </div>
          <div
            className="rounded-card bg-white/70 p-3 shadow-card"
            data-testid="coll-overall"
          >
            <div className="grid gap-2 sm:grid-cols-3">
              <StatCard
                label="Overall Cash"
                value={money(q.data.overall.cashPaise)}
              />
              <StatCard
                label="Overall Online"
                value={money(q.data.overall.onlinePaise)}
              />
              <StatCard
                label="Grand Total"
                value={money(q.data.overall.totalPaise)}
              />
            </div>
          </div>
          <p className="text-sm text-ink-muted">
            Collected today:{" "}
            <b className="text-ink">{money(q.data.overall.totalPaise)}</b> ·{" "}
            <b className="text-ink">{q.data.overall.receipts}</b> receipt
            {q.data.overall.receipts === 1 ? "" : "s"} generated
          </p>
        </div>
      )}
    </Card>
  );
}

/**
 * Cashier only: the one big button for the job done all day. Opens Collect Fee.
 */
function CollectFeesButton() {
  return (
    <Link
      to="/collect-fee"
      className="group flex items-center gap-4 rounded-card bg-linear-to-r from-brand to-brand-dark px-5 py-4 text-white shadow-card transition hover:-translate-y-0.5 hover:shadow-lift focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
    >
      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-md bg-white/20">
        <Icon name="receipt" size={26} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-xl font-bold">Collect Fees</span>
        <span className="block text-sm text-white/80">
          Find a student and take a payment
        </span>
      </span>
      <span className="transition group-hover:translate-x-1">
        <Icon name="chevron" size={26} />
      </span>
    </Link>
  );
}

/**
 * The "Fees" card: School and Bus rows. The Admin, Principal and Cashier all see this same card.
 * The fee-plan problems and the Fees Database link are for the Admin / Principal only.
 */
function FeesCard({
  fy,
  feesByKind,
  noPlanStudents,
  feePlan,
  showAdminLinks = false,
}) {
  return (
    <Card title={`Fees ${fy}`}>
      <div className="flex flex-col gap-3">
        <FeeRow label="School" tone="blue" t={feesByKind.school} />
        <FeeRow label="Bus" tone="teal" t={feesByKind.bus} />
      </div>
      <p className="mt-2 text-xs text-ink-muted">
        Billed and collected count only the months whose due date has passed.
        Billed - collected - rebate = due till today. "Not yet due" is already
        posted but its due date is still to come.
      </p>
      {noPlanStudents > 0 && (
        <p className="mt-3 text-sm text-warning">
          {noPlanStudents} students have no fees posted yet.
          {showAdminLinks && (
            <>
              {" "}
              <Link className="underline" to="/fees-database">
                Open Fees Database
              </Link>
            </>
          )}
        </p>
      )}
      {/* Fees are posted automatically; this lists what the last run could not price. */}
      {showAdminLinks && feePlan?.problems?.length > 0 && (
        <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm">
          <p className="font-medium text-warning">
            Fees were NOT posted for some students (fix the fee chart or the
            student record):
          </p>
          <ul className="mt-1 list-disc pl-5 text-ink-muted">
            {feePlan.problems.map((p) => (
              <li key={p.reason}>
                {p.count} student{p.count > 1 ? "s" : ""}: {p.reason} (e.g.{" "}
                {p.examples.join(", ")})
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}

/** Cashier: the same Fees card, fed by the funds-free /dashboard/fee-totals route. */
function FeeTotalsCard() {
  const q = useQuery({
    queryKey: ["dashboard", "fee-totals"],
    queryFn: () => api("/api/dashboard/fee-totals"),
    refetchInterval: 60_000,
    retry: false,
  });
  if (q.isPending) return <Spinner label="Loading fee totals" />;
  if (q.isError)
    return (
      <ErrorState
        message={errorText(q.error)}
        onRetry={() => void q.refetch()}
      />
    );
  return (
    <FeesCard
      fy={q.data.fy}
      feesByKind={q.data.feesByKind}
      noPlanStudents={q.data.noPlanStudents}
    />
  );
}

/** One balance in the Funds strip: icon, label (a <p>), then the amount (the next <p>). */
function FundTile({ icon, label, value, extra }) {
  return (
    <div
      className={`flex max-w-full min-w-40 flex-auto shrink-0 items-center gap-3 px-3 py-2 ${extra ? "border-l border-line" : ""}`}
    >
      <IconTile name={icon} box="h-9 w-9" size={18} />
      <div className="min-w-0">
        <p className="truncate text-xs text-ink-muted">{label}</p>
        <p className="text-lg font-semibold text-ink">{value}</p>
      </div>
    </div>
  );
}

/** Teacher: my class and how many students it has. */
function TeacherClassCard() {
  const mine = useQuery({
    queryKey: ["teacher-class"],
    queryFn: () => api("/api/teacher/class"),
  });
  return (
    <Card title="My class">
      {mine.isPending && <Spinner label="Loading your class" />}
      {mine.isError && (
        <ErrorState
          message={mine.error.message}
          onRetry={() => void mine.refetch()}
        />
      )}
      {mine.data && !mine.data.assigned && (
        <EmptyState
          title="No class is assigned to you yet"
          description="Ask the Admin to make you the class teacher of a section."
        />
      )}
      {mine.data?.assigned && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-ink">
            <b>
              {mine.data.classLabel}
              {mine.data.section ? ` - ${mine.data.section}` : ""}
            </b>
            : {mine.data.activeStudents} active student
            {mine.data.activeStudents === 1 ? "" : "s"}
          </p>
          <Link
            to="/my-class"
            className="text-sm font-medium text-brand hover:underline"
          >
            Open my class
          </Link>
        </div>
      )}
    </Card>
  );
}

/** Admin and Principal: funds, fees, class-wise students and what is waiting, all from real records. */
function Overview() {
  const q = useQuery({
    queryKey: ["dashboard", "overview"],
    queryFn: () => api("/api/dashboard/overview"),
    refetchInterval: 60_000,
    retry: false,
  });
  if (q.isPending) return <Spinner label="Loading the overview" />;
  if (q.isError)
    return (
      <ErrorState
        message={errorText(q.error)}
        onRetry={() => void q.refetch()}
      />
    );
  const d = q.data;
  const bankTotal = d.funds.banks.reduce((n, b) => n + b.balancePaise, 0);
  const cashTotal = d.funds.cashPaise ?? 0; // school cash only: petty cash is a separate fund
  return (
    <>
      <Card title="Funds" subtitle="ACCOUNTS & BALANCES">
        <div
          className="grid items-stretch gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(14rem,max-content)]"
          data-testid="funds-total"
        >
          <div className="flex flex-wrap items-center rounded-md border border-line bg-white p-1">
            <FundTile icon="cash" label="Total cash" value={money(cashTotal)} />
            {d.funds.banks.map((b) => (
              <FundTile
                key={b.id ?? b.name}
                icon="bank"
                label={b.name}
                value={money(b.balancePaise)}
              />
            ))}
            {d.funds.banks.length === 0 && (
              <p className="px-4 text-sm text-ink-muted">
                No bank account added yet.
              </p>
            )}
            <FundTile
              icon="bank"
              label="Total online"
              value={money(bankTotal)}
              extra
            />
          </div>
          <div className="flex items-center gap-3 rounded-md bg-brand px-4 py-3 text-white">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/20">
              <Icon name="layers" size={18} />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-medium text-white">Total funds</p>
              <p className="text-xl font-semibold leading-tight">
                {money(cashTotal + bankTotal)}
              </p>
            </div>
          </div>
        </div>
        <div className="mt-3 flex items-center gap-3 rounded-md border border-line bg-white px-3 py-2">
          <IconTile name="coins" tone="purple" box="h-9 w-9" size={18} />
          <p className="flex-1 text-sm font-medium text-ink">Petty cash</p>
          <p className="text-lg font-semibold text-ink">
            {money(d.funds.pettyPaise)}
          </p>
        </div>
      </Card>
      {d.unclosedYears?.length > 0 && (
        <div
          role="alert"
          className="rounded-card border border-red-200 bg-red-50 p-3 text-sm text-danger"
        >
          {d.unclosedYears.join(", ")} is not closed. Students who still owe for
          it cannot pay fees or get a TC until the Admin closes it.{" "}
          <Link className="underline" to="/session">
            Open Session
          </Link>
        </div>
      )}
      <CollectionCard />
      <FeesCard
        fy={d.fy}
        feesByKind={d.feesByKind}
        noPlanStudents={d.noPlanStudents}
        feePlan={d.feePlan}
        showAdminLinks
      />
      <div className="grid items-start gap-4 lg:grid-cols-[24rem_minmax(0,1fr)]">
        <ClassStrength />
        <Card title="Watch and follow up" icon="doc">
          <div className="flex flex-col gap-3">
            <WaitingRow
              icon="receipt"
              label="Receipts cancelled today"
              count={d.cancelledToday?.count ?? 0}
              caption={
                d.cancelledToday?.count
                  ? `${money(d.cancelledToday.totalPaise)} removed from today's collection`
                  : "none today"
              }
              to="/fees-receipts?status=cancelled"
            />
            <div className="glass flex items-center gap-3 rounded-md p-3">
              <IconTile name="doc" box="h-10 w-10" size={20} />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-ink">Payroll</p>
                <p className="text-xs text-ink-muted">
                  {d.payroll
                    ? `${d.payroll.month} finalised${d.payroll.finalizedByName ? ` by ${d.payroll.finalizedByName}` : ""} on ${dateText(d.payroll.finalizedAt)}`
                    : "No month finalised yet"}
                </p>
              </div>
            </div>
            <WaitingRow
              icon="cap"
              label="New students paid, not linked"
              count={d.pending.unlinkedPayers ?? 0}
              caption="admit them to link the receipt to a student"
              to="/new-admissions"
            />
          </div>
        </Card>
      </div>
    </>
  );
}

export function Dashboard() {
  const { role } = useAuth();
  const health = useQuery({
    queryKey: ["health"],
    queryFn: () => api("/api/health"),
    refetchInterval: 30_000,
    retry: false,
  });
  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Dashboard" />
      {role === "admin" && <BackupReminder />}
      <div className="grid gap-6">
        <div className="flex min-w-0 flex-col gap-4">
          {role === "cashier" && (
            <>
              <CollectFeesButton />
              <CollectionCard />
              <FeeTotalsCard />
              <div className="grid items-start gap-4 lg:grid-cols-[24rem_minmax(0,1fr)]">
                <ClassStrength />
              </div>
            </>
          )}
          {role === "teacher" && <TeacherClassCard />}
          {can(role, "dashboard.overview") && <Overview />}
          <Card title="System status">
            {health.isPending && (
              <Spinner label="Checking that everything is ready" />
            )}
            {health.isError && (
              <ErrorState
                message="We couldn't check the system status. Please try again in a moment."
                onRetry={() => void health.refetch()}
              />
            )}
            {health.data && (
              <div className="flex items-center gap-3">
                <Badge
                  tone={health.data.status === "ok" ? "success" : "warning"}
                >
                  {health.data.status === "ok"
                    ? "Everything is working"
                    : "Some features may be unavailable"}
                </Badge>
              </div>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
