import { useQueryClient } from "@tanstack/react-query";
import { lazy, useEffect, useState } from "react";
import {
  Navigate,
  Route,
  Routes,
  useNavigate,
  useParams,
} from "react-router-dom";
import { SOFTWARE, navForRole } from "@erp/shared";
import { useAuth } from "./auth/AuthContext";
import { ClassSetupGate } from "./components/ClassSetupGate";
import { Button, ErrorState } from "./components/ui";
import { AppShell } from "./layout/AppShell";
import { ComingSoon } from "./pages/ComingSoon";
import { Login } from "./pages/Login";
import { OwnerOwners } from "./pages/OwnerOwners";
import { OwnerShell } from "./layout/OwnerShell";
import { OwnerSchoolUsers } from "./pages/OwnerSchoolUsers";
import { OwnerSchools } from "./pages/OwnerSchools";

const Payroll = lazy(() =>
  import("./pages/Payroll").then((m) => ({ default: m.Payroll })),
);
const Employees = lazy(() =>
  import("./pages/Employees").then((m) => ({ default: m.Employees })),
);
const EmployeeProfile = lazy(() =>
  import("./pages/EmployeeProfile").then((m) => ({
    default: m.EmployeeProfile,
  })),
);
const EmployeeForm = lazy(() =>
  import("./pages/EmployeeForm").then((m) => ({ default: m.EmployeeForm })),
);
const Dashboard = lazy(() =>
  import("./pages/Dashboard").then(({ Dashboard }) => ({ default: Dashboard })),
);
const BankCash = lazy(() =>
  import("./pages/BankCash").then(({ BankCash }) => ({ default: BankCash })),
);
const CollectFee = lazy(() =>
  import("./pages/CollectFee").then(({ CollectFee }) => ({
    default: CollectFee,
  })),
);
const ExpenseVoucher = lazy(() =>
  import("./pages/ExpenseVoucher").then(({ ExpenseVoucher }) => ({
    default: ExpenseVoucher,
  })),
);
const ExpenseVouchers = lazy(() =>
  import("./pages/Expenses").then(({ ExpenseVouchers }) => ({
    default: ExpenseVouchers,
  })),
);
const ExpensePayments = lazy(() =>
  import("./pages/Expenses").then(({ ExpensePayments }) => ({
    default: ExpensePayments,
  })),
);
const PettyCash = lazy(() =>
  import("./pages/PettyCash").then(({ PettyCash }) => ({ default: PettyCash })),
);
const AuditLog = lazy(() =>
  import("./pages/AuditLog").then(({ AuditLog }) => ({ default: AuditLog })),
);
const Cashbook = lazy(() =>
  import("./pages/Cashbook").then(({ Cashbook }) => ({ default: Cashbook })),
);
const Reports = lazy(() =>
  import("./pages/Reports").then(({ Reports }) => ({ default: Reports })),
);
const BonafideCertificate = lazy(() =>
  import("./pages/BonafideCertificate").then(({ BonafideCertificate }) => ({
    default: BonafideCertificate,
  })),
);
const TransferCertificate = lazy(() =>
  import("./pages/TransferCertificate").then(({ TransferCertificate }) => ({
    default: TransferCertificate,
  })),
);
const Rebates = lazy(() =>
  import("./pages/Rebates").then(({ Rebates }) => ({ default: Rebates })),
);
const Transport = lazy(() =>
  import("./pages/Transport").then(({ Transport }) => ({ default: Transport })),
);
const ClassSetup = lazy(() =>
  import("./pages/ClassSetup").then(({ ClassSetup }) => ({
    default: ClassSetup,
  })),
);
const FeeStructure = lazy(() =>
  import("./pages/FeeStructure").then(({ FeeStructure }) => ({
    default: FeeStructure,
  })),
);
const FeesDatabase = lazy(() =>
  import("./pages/FeesDatabase").then(({ FeesDatabase }) => ({
    default: FeesDatabase,
  })),
);
const NewAdmissions = lazy(() =>
  import("./pages/NewAdmissions").then(({ NewAdmissions }) => ({
    default: NewAdmissions,
  })),
);
const SystemSettings = lazy(() =>
  import("./pages/SystemSettings").then(({ SystemSettings }) => ({
    default: SystemSettings,
  })),
);
const MyClass = lazy(() =>
  import("./pages/MyClass").then(({ MyClass }) => ({ default: MyClass })),
);
const MyClassStudent = lazy(() =>
  import("./pages/MyClassStudent").then(({ MyClassStudent }) => ({
    default: MyClassStudent,
  })),
);
const AccessControl = lazy(() =>
  import("./pages/AccessControl").then(({ AccessControl }) => ({
    default: AccessControl,
  })),
);
const UsersSettings = lazy(() =>
  import("./pages/UsersSettings").then(({ UsersSettings }) => ({
    default: UsersSettings,
  })),
);
const Approvals = lazy(() =>
  import("./pages/Approvals").then(({ Approvals }) => ({
    default: Approvals,
  })),
);
const DataImport = lazy(() =>
  import("./pages/DataImport").then(({ DataImport }) => ({
    default: DataImport,
  })),
);
const ImportOldFees = lazy(() =>
  import("./pages/ImportOldFees").then(({ ImportOldFees }) => ({
    default: ImportOldFees,
  })),
);
const ImportReceipts = lazy(() =>
  import("./pages/ImportReceipts").then(({ ImportReceipts }) => ({
    default: ImportReceipts,
  })),
);
const ReceiptView = lazy(() =>
  import("./pages/ReceiptView").then(({ ReceiptView }) => ({
    default: ReceiptView,
  })),
);
const Receipts = lazy(() =>
  import("./pages/Receipts").then(({ Receipts }) => ({ default: Receipts })),
);
const ImportStudents = lazy(() =>
  import("./pages/ImportStudents").then(({ ImportStudents }) => ({
    default: ImportStudents,
  })),
);
const StudentFeeDetails = lazy(() =>
  import("./pages/StudentFeeDetails").then(({ StudentFeeDetails }) => ({
    default: StudentFeeDetails,
  })),
);
const StudentProfile = lazy(() =>
  import("./pages/StudentProfile").then(({ StudentProfile }) => ({
    default: StudentProfile,
  })),
);
const StudentForm = lazy(() =>
  import("./pages/StudentForm").then(({ StudentForm }) => ({
    default: StudentForm,
  })),
);
const Students = lazy(() =>
  import("./pages/Students").then(({ Students }) => ({ default: Students })),
);
const Session = lazy(() =>
  import("./pages/Session").then(({ Session }) => ({ default: Session })),
);
const Promotion = lazy(() =>
  import("./pages/Promotion").then(({ Promotion }) => ({ default: Promotion })),
);

const ROLE_NAME = {
  admin: "Admin",
  cashier: "Cashier",
  principal: "Principal",
  accountant: "Accountant",
  teacher: "Teacher",
};

/**
 * Shown once, right after a fresh sign-in (not on a page reload): a plain white screen that says
 * "Welcome, Cashier", then fades away to show the app that is already loaded underneath.
 */
function WelcomeSplash({ role, onDone }) {
  useEffect(() => {
    const calm = window.matchMedia?.(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    const timer = setTimeout(onDone, calm ? 500 : 800);
    return () => clearTimeout(timer);
  }, [onDone]);
  return (
    <div
      role="status"
      aria-live="polite"
      className="welcome-screen fixed inset-0 z-[100] flex items-center justify-center bg-white"
    >
      <p className="welcome-text text-3xl font-semibold text-ink md:text-5xl">
        Welcome, {ROLE_NAME[role] ?? "User"}
      </p>
    </div>
  );
}

/** After this long on the start screen, show the buttons and the support contact. */
const SLOW_START_MS = 10_000;

/**
 * The first screen while the app starts and checks whether someone is already signed in:
 * a full white loading screen with the school logo, instead of a small spinner in a corner.
 */
function StartScreen({ reconnecting = false, onRetry, onSignOut }) {
  // A request that never answers would leave only a spinner, so offer the way out after a while.
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), SLOW_START_MS);
    return () => clearTimeout(timer);
  }, []);
  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-5 bg-white"
    >
      <img
        src="/ak.jpg"
        alt="Aksoftech ERP"
        className="h-24 w-24 object-contain"
      />
      <span
        aria-hidden
        className="h-8 w-8 animate-spin rounded-full border-[3px] border-line border-t-brand"
      />
      <p className="text-sm text-ink-muted">Getting things ready…</p>
      {slow && (
        <div className="flex max-w-xs flex-col items-center gap-3 text-center">
          <div className="flex flex-wrap justify-center gap-2">
            <Button onClick={onRetry}>Try again</Button>
            <Button variant="secondary" onClick={onSignOut}>
              Sign out
            </Button>
          </div>
          <p className="text-xs text-ink-muted">
            Still stuck? Call {SOFTWARE.phone} or write to {SOFTWARE.email}.
          </p>
        </div>
      )}
      {reconnecting && (
        <div
          role="status"
          className="fixed bottom-4 left-4 flex max-w-xs items-center gap-3 rounded-md border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900 shadow-card"
        >
          <span
            aria-hidden
            className="h-2.5 w-2.5 shrink-0 animate-pulse rounded-full bg-brand"
          />
          <span>
            <span className="block font-medium">
              This is taking longer than usual.
            </span>
            <span className="block text-xs text-blue-800/80">
              Please keep this page open. We'll keep trying.
            </span>
          </span>
        </div>
      )}
    </div>
  );
}

function FullPage({ children }) {
  return (
    <div className="mx-auto flex min-h-full max-w-md items-center p-6">
      {children}
    </div>
  );
}

/**
 * Frontend guards are UX only; the API enforces roles on every request (Step 2 tests prove it).
 * Routes come from the signed-in role's own navigation, so typing another role's URL falls
 * through to "/".
 */
function LegacyVoucherRedirect() {
  const { id } = useParams();
  return <Navigate to={`/expense-vouchers/${id}`} replace />;
}

export function App() {
  const {
    status,
    role,
    canDo,
    loadError,
    retry,
    reconnecting,
    welcome,
    dismissWelcome,
    signOut,
  } = useAuth();
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  // After sign-out: forget everything the last person saw (so the next login never shows their
  // cached data) and go back to the dashboard, so a new login always starts at "/".
  useEffect(() => {
    if (status === "signedOut") {
      queryClient.clear();
      navigate("/", { replace: true });
    }
  }, [status, queryClient, navigate]);

  if (status === "unconfigured") {
    return (
      <FullPage>
        <ErrorState message="Sign-in is temporarily unavailable. Please contact your school administrator." />
      </FullPage>
    );
  }
  if (status === "loading")
    return (
      <StartScreen
        reconnecting={reconnecting}
        onRetry={retry}
        // No audit call first: the server is the thing that is not answering.
        onSignOut={() => void signOut(null)}
      />
    );
  if (status === "error") {
    return (
      <FullPage>
        <ErrorState message={loadError} onRetry={retry} />
      </FullPage>
    );
  }
  if (status === "signedOut") return <Login />;

  // The platform Owner has their own small area: no school screens, no school data calls.
  if (role === "owner") {
    return (
      <Routes>
        <Route element={<OwnerShell />}>
          <Route path="/owner/schools" element={<OwnerSchools />} />
          <Route path="/owner/owners" element={<OwnerOwners />} />
          <Route
            path="/owner/schools/:tenantId"
            element={<OwnerSchoolUsers />}
          />
          <Route path="*" element={<Navigate to="/owner/schools" replace />} />
        </Route>
      </Routes>
    );
  }

  const items = navForRole(role).filter((i) => i.path !== "/");
  return (
    <ClassSetupGate>
      {welcome && <WelcomeSplash role={role} onDone={dismissWelcome} />}
      <Routes>
        <Route element={<AppShell />}>
          <Route index element={<Dashboard />} />
          {items
            .filter(
              (i) =>
                i.key !== "students" &&
                i.key !== "employees" &&
                i.key !== "payroll" &&
                i.key !== "data-import" &&
                i.key !== "fee-structure" &&
                i.key !== "classes" &&
                i.key !== "collect-fee" &&
                i.key !== "receipts" &&
                i.key !== "expense-vouchers" &&
                i.key !== "payments" &&
                i.key !== "petty-cash" &&
                i.key !== "bank-cash" &&
                i.key !== "fees-receipts" &&
                i.key !== "fees-database" &&
                i.key !== "rebates" &&
                i.key !== "transport" &&
                i.key !== "cashbook" &&
                i.key !== "reports" &&
                i.key !== "audit-log" &&
                i.key !== "transfer-certificate" &&
                i.key !== "bonafide-certificate" &&
                i.key !== "approvals" &&
                i.key !== "users-settings" &&
                i.key !== "access-control" &&
                i.key !== "my-class" &&
                i.key !== "system-settings" &&
                i.key !== "new-admissions" &&
                i.key !== "session" &&
                i.key !== "promotion",
            )
            .map((i) => (
              <Route key={i.key} path={i.path} element={<ComingSoon />} />
            ))}
          {canDo("accounts.view") && (
            <Route path="/petty-cash" element={<PettyCash />} />
          )}
          {canDo("accounts.view") && (
            <Route path="/bank-cash" element={<BankCash />} />
          )}
          {canDo("accounts.view") && (
            <Route path="/expense-vouchers" element={<ExpenseVouchers />} />
          )}
          {canDo("accounts.view") && (
            <Route path="/payments" element={<ExpensePayments />} />
          )}
          {canDo("accounts.view") && (
            <Route path="/expense-vouchers/:id" element={<ExpenseVoucher />} />
          )}
          {/* old addresses (bookmarks, old links) */}
          <Route
            path="/expenses"
            element={<Navigate to="/expense-vouchers" replace />}
          />
          <Route path="/expenses/:id" element={<LegacyVoucherRedirect />} />
          <Route path="/fees-database" element={<FeesDatabase />} />
          <Route
            path="/fees-database/students/:id"
            element={<StudentFeeDetails />}
          />
          {canDo("rebate.view") && (
            <Route path="/rebates" element={<Rebates />} />
          )}
          <Route path="/transport" element={<Transport />} />
          <Route path="/cashbook" element={<Cashbook />} />
          {canDo("report.view") && (
            <Route path="/reports" element={<Reports />} />
          )}
          {canDo("audit.view") && (
            <Route path="/audit-log" element={<AuditLog />} />
          )}
          <Route
            path="/transfer-certificate"
            element={<TransferCertificate />}
          />
          <Route
            path="/bonafide-certificate"
            element={<BonafideCertificate />}
          />
          {canDo("session.view") && (
            <Route path="/session" element={<Session />} />
          )}
          {canDo("promotion.view") && (
            <Route path="/promotion" element={<Promotion />} />
          )}
          {canDo("cancellation.decide") && (
            <Route path="/approvals" element={<Approvals />} />
          )}
          {canDo("teacher.view") && (
            <>
              <Route path="/my-class" element={<MyClass />} />
              <Route path="/my-class/:id" element={<MyClassStudent />} />
            </>
          )}
          {canDo("access.manage") && (
            <Route path="/access-control" element={<AccessControl />} />
          )}
          {canDo("user.manage") && (
            <Route path="/users-settings" element={<UsersSettings />} />
          )}
          {canDo("class.manage") && (
            <Route path="/classes" element={<ClassSetup />} />
          )}
          {canDo("backup.manage") && (
            <Route path="/system-settings" element={<SystemSettings />} />
          )}
          <Route path="/new-admissions" element={<NewAdmissions />} />
          <Route path="/students" element={<Students />} />
          {canDo("employee.read") && (
            <Route path="/employees" element={<Employees />} />
          )}
          {canDo("payroll.read") && (
            <Route path="/payroll" element={<Payroll />} />
          )}
          {canDo("employee.read") && (
            <Route path="/employees/:id" element={<EmployeeProfile />} />
          )}
          <Route path="/students/:id" element={<StudentProfile />} />
          <Route path="/fee-structure" element={<FeeStructure />} />
          <Route path="/receipts/:id" element={<ReceiptView />} />
          {canDo("receipt.cancel.request") && (
            <Route path="/receipts" element={<Receipts />} />
          )}
          {canDo("receipt.export") && (
            <Route path="/fees-receipts" element={<Receipts />} />
          )}
          {canDo("receipt.collect") && (
            <Route path="/collect-fee" element={<CollectFee />} />
          )}
          {canDo("student.import") && (
            <Route path="/data-import" element={<DataImport />} />
          )}
          {canDo("student.import") && (
            <Route path="/data-import/students" element={<ImportStudents />} />
          )}
          {canDo("student.import") && (
            <Route path="/data-import/old-fees" element={<ImportOldFees />} />
          )}
          {canDo("student.import") && (
            <Route
              path="/data-import/receipts/:kind"
              element={<ImportReceipts />}
            />
          )}
          {canDo("employee.write") && (
            <Route path="/employees/new" element={<EmployeeForm />} />
          )}
          {canDo("employee.write") && (
            <Route path="/employees/:id/edit" element={<EmployeeForm />} />
          )}
          {canDo("student.write") && (
            <Route path="/students/new" element={<StudentForm />} />
          )}
          {canDo("student.write") && (
            <Route path="/students/:id/edit" element={<StudentForm />} />
          )}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </ClassSetupGate>
  );
}
