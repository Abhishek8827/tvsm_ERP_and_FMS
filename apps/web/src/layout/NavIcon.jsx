import {
  Banknote,
  ShieldCheck,
  BookOpenCheck,
  Bus,
  CalendarCheck,
  CalendarClock,
  CalendarDays,
  CircleDashed,
  ClipboardList,
  Database,
  FileBadge,
  FileClock,
  GraduationCap,
  HandCoins,
  IdCard,
  Landmark,
  LayoutDashboard,
  Percent,
  PiggyBank,
  Receipt,
  ReceiptIndianRupee,
  Settings,
  TableProperties,
  Trophy,
  Upload,
  UserPlus,
  Users,
  UsersRound,
  Wallet,
  BarChart3,
  BadgeCheck,
} from "lucide-react";

/** Sidebar and shortcut icons (Lucide). Add a page: map its `key` here, or it shows a plain ring. */
const ICONS = {
  dashboard: LayoutDashboard,
  "collect-fee": ReceiptIndianRupee,
  receipts: Receipt,
  "fees-receipts": Receipt,
  approvals: BadgeCheck,
  students: GraduationCap,
  "fee-structure": TableProperties,
  "fees-database": Database,
  rebates: Percent,
  transport: Bus,
  cashbook: BookOpenCheck,
  "expense-vouchers": Wallet,
  payments: HandCoins,
  "petty-cash": PiggyBank,
  "bank-cash": Landmark,
  reports: BarChart3,
  "transfer-certificate": FileBadge,
  "bonafide-certificate": BadgeCheck,
  session: CalendarDays,
  "marks-entry": ClipboardList,
  "admit-cards": IdCard,
  results: Trophy,
  attendance: CalendarCheck,
  timetable: CalendarClock,
  employees: UsersRound,
  payroll: Banknote,
  "data-import": Upload,
  "users-settings": Users,
  "access-control": ShieldCheck,
  "my-class": GraduationCap,
  "new-admissions": UserPlus,
  "system-settings": Settings,
  "audit-log": FileClock,
};

export function NavIcon({ name, size = 20 }) {
  const Cmp = ICONS[name] ?? CircleDashed;
  return (
    <Cmp
      size={size}
      strokeWidth={1.8}
      aria-hidden="true"
      className="shrink-0"
    />
  );
}
