/**
 * Builds the Cashbook of ONE day from the day's raw records. Pure (no database), so every figure
 * can be tested. The page follows the school's notebook:
 *  1 school fee receipts, 2 bus fee receipts, 3 expense summary, 4 cash balance, 5 online balance
 *  (per bank), 6 transport vendor account.
 * Identity that always holds for an account:  closing = opening + receipts + other - expenses.
 */
import { TRANSPORT_HEAD_NAME } from "@erp/shared";
import { splitsOf } from "./receiptSplits.js";

const sum = (rows, f) => rows.reduce((n, r) => n + f(r), 0);
const EXPENSE_TYPES = ["expense_payment", "payment_reversal", "payment_refund"];
const BANK_PREFIX = "bank:";
// 'bank:<id>' -> '<id>' (only a real prefix is cut); anything else -> null.
const bankIdOf = (account) =>
  typeof account === "string" && account.startsWith(BANK_PREFIX)
    ? account.slice(BANK_PREFIX.length)
    : null;
const norm = (v) =>
  String(v ?? "")
    .trim()
    .toLowerCase();

export function buildCashbook({
  date,
  receipts,
  ledgerDay,
  opening,
  payments,
  banks,
  settings,
  transportBefore,
  transportHeadName = TRANSPORT_HEAD_NAME,
  cancelledToday = 0,
}) {
  const bankName = new Map(banks.map((b) => [String(b._id), b.name]));
  const pay = new Map(payments.map((p) => [String(p._id), p]));

  const receiptRow = (r) => ({
    id: String(r._id),
    number: r.number,
    studentId: r.studentId ? String(r.studentId) : null,
    admissionNo: r.student?.admissionNo ?? "",
    classKey: r.student?.classKey ?? "",
    section: r.student?.section ?? "",
    name: r.student?.name ?? "",
    cashPaise: sum(
      splitsOf(r).filter((s) => s.mode === "cash"),
      (s) => s.amountPaise,
    ),
    onlinePaise: sum(
      splitsOf(r).filter((s) => s.mode !== "cash"),
      (s) => s.amountPaise,
    ),
    mode: r.mode,
    // bank names of every online payment (a split receipt can have more than one)
    bankName:
      splitsOf(r)
        .filter((s) => s.mode !== "cash")
        .map((s) => s.bankName ?? bankName.get(String(s.bankId)) ?? null)
        .filter(Boolean)
        .join(", ") || null,
    duePaise: r.dueAfterPaise ?? 0,
  });
  const section = (kind) => {
    const rows = receipts.filter((r) => r.kind === kind).map(receiptRow);
    return {
      rows,
      cashPaise: sum(rows, (r) => r.cashPaise),
      onlinePaise: sum(rows, (r) => r.onlinePaise),
      totalPaise: sum(rows, (r) => r.cashPaise + r.onlinePaise),
    };
  };
  const school = section("school");
  const bus = section("transport");

  const accountLabel = (a) =>
    a === "cash" ? "Cash" : (bankName.get(bankIdOf(a)) ?? "Bank");
  const expenseEntries = ledgerDay.filter((e) =>
    EXPENSE_TYPES.includes(e.type),
  );
  const expenseRows = expenseEntries.map((e) => {
    const p = pay.get(String(e.refId));
    const reversal =
      e.type === "payment_reversal" || e.type === "payment_refund";
    const refund = e.type === "payment_refund";
    return {
      id: String(e._id),
      voucherId: p?.voucherId ? String(p.voucherId) : null,
      voucherNo: p?.voucherNumber ?? e.note ?? "",
      head: p?.headName ?? "",
      payee: p?.payeeName ?? "",
      // Positive = money spent; a reversal is shown as a negative expense (money came back).
      amountPaise: -e.amountPaise,
      reversal,
      refund,
      by: p?.authorisedBy ?? "",
      account: e.account,
      mode: accountLabel(e.account),
    };
  });
  const expenseTotal = sum(expenseRows, (r) => r.amountPaise);

  // One account block: opening + the day's receipts + other movements - expenses = closing.
  const block = (account, receiptPaise) => {
    const open = opening[account] ?? 0;
    const spent = sum(
      expenseRows.filter((r) => r.account === account),
      (r) => r.amountPaise,
    );
    const other = sum(
      ledgerDay.filter(
        (e) => e.account === account && !EXPENSE_TYPES.includes(e.type),
      ),
      (e) => e.amountPaise,
    );
    return {
      openingPaise: open,
      receiptsPaise: receiptPaise,
      otherPaise: other, // transfers, petty cash top-ups, opening-balance entries of this day
      expensePaise: spent,
      closingPaise: open + receiptPaise + other - spent,
    };
  };
  const allSplits = receipts.flatMap((r) => splitsOf(r));
  const cashReceipts = sum(
    allSplits.filter((s) => s.mode === "cash"),
    (s) => s.amountPaise,
  );
  const cash = block("cash", cashReceipts);

  // Every active bank, plus any bank that has money movements even if it was switched off.
  const bankIds = new Set(banks.map((b) => String(b._id)));
  for (const k of Object.keys(opening))
    if (bankIdOf(k)) bankIds.add(bankIdOf(k));
  for (const e of ledgerDay)
    if (bankIdOf(e.account)) bankIds.add(bankIdOf(e.account));
  for (const s of allSplits)
    if (s.mode !== "cash" && s.bankId) bankIds.add(String(s.bankId));
  const banksOut = [...bankIds].map((id) => {
    const rec = sum(
      allSplits.filter((s) => s.mode !== "cash" && String(s.bankId) === id),
      (s) => s.amountPaise,
    );
    return {
      id,
      name: bankName.get(id) ?? "Bank",
      ...block(`bank:${id}`, rec),
    };
  });
  const online = {
    banks: banksOut,
    // UPI / QR receipts with no bank chosen (old receipts) are not in any bank's balance.
    unassignedPaise: sum(
      allSplits.filter((s) => s.mode !== "cash" && !s.bankId),
      (s) => s.amountPaise,
    ),
    openingPaise: sum(banksOut, (b) => b.openingPaise),
    receiptsPaise: sum(banksOut, (b) => b.receiptsPaise),
    otherPaise: sum(banksOut, (b) => b.otherPaise),
    expensePaise: sum(banksOut, (b) => b.expensePaise),
    closingPaise: sum(banksOut, (b) => b.closingPaise),
  };

  // Transport vendor account (needs the Admin's settings).
  // The transport head is fixed (decision 2026-11-09): only TRANSPORT SERVICES is transport expense.
  const heads = [norm(transportHeadName)];
  const tExpenseRows = expenseRows.filter((r) => heads.includes(norm(r.head)));
  const configured = !!settings?.transportStartDate;
  const started = configured && date >= settings.transportStartDate;
  const tIncomeCash = bus.cashPaise;
  const tIncomeOnline = bus.onlinePaise;
  const tExpense = sum(tExpenseRows, (r) => r.amountPaise);
  const tOpening = started
    ? date === settings.transportStartDate
      ? (settings.transportOpeningPaise ?? 0)
      : (transportBefore ?? 0)
    : 0;
  const transport = {
    configured,
    started,
    startDate: settings?.transportStartDate ?? null,
    heads: [transportHeadName],
    openingPaise: tOpening,
    incomeCashPaise: tIncomeCash,
    incomeOnlinePaise: tIncomeOnline,
    incomePaise: tIncomeCash + tIncomeOnline,
    expenseRows: tExpenseRows,
    expensePaise: tExpense,
    closingPaise: tOpening + tIncomeCash + tIncomeOnline - tExpense,
  };

  return {
    date,
    cancelledToday,
    school,
    bus,
    expenses: { rows: expenseRows, totalPaise: expenseTotal },
    cash,
    online,
    transport,
    // Grand picture for the top cards.
    totals: {
      receiptsPaise: school.totalPaise + bus.totalPaise,
      expensePaise: expenseTotal,
      closingPaise: cash.closingPaise + online.closingPaise,
    },
  };
}
