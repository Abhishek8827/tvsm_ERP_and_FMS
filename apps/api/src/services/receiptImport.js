import { istStartOfDay, rupeesToPaise } from "@erp/shared";

/**
 * Old receipts (written on paper / Excel before this system) -> rows the importer understands.
 * Pure logic, no database. The sheet is the school's own working sheet: the name / class / village
 * columns are lookups that often show "-", so ONLY the scholar number identifies the student.
 */
const norm = (h) =>
  String(h ?? "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");

// header -> field, per kind
const SCHOOL = {
  RECEIPTNO: 'receiptNo', DATE: 'date', SCHNO: 'admissionNo', FORMNO: 'formNo',
  FORMFEES: 'form', ADMISSIONFEES: 'admission', SCHOOLFEES: 'new', OLDFEES: 'old',
  TCOTHER: 'other', MODE: 'mode', TOTALRECEIVED: 'total',
}; // prettier-ignore
const TRANSPORT = {
  RECEIPTNO: 'receiptNo', DATE: 'date', SCHNO: 'admissionNo', FORMNO: 'formNo',
  NEWFEES: 'new', OLDFEES: 'old', PAYMENTMODE: 'mode', MODE: 'mode', TOTALRECEIVED: 'total',
}; // prettier-ignore
export const FIELDS = { school: SCHOOL, transport: TRANSPORT };
export const SERIES = { school: "S", transport: "T" };

/** Does this sheet look like the school / transport receipt sheet? (Used to pick the sheet.) */
export function sheetFits(sheet, kind) {
  const keys = new Set((sheet?.[0] ?? []).map(norm));
  if (!keys.has("RECEIPTNO") || !keys.has("DATE") || !keys.has("TOTALRECEIVED"))
    return false;
  return kind === "transport"
    ? keys.has("VILLAGE") || keys.has("NEWFEES")
    : keys.has("SCHOOLFEES") || keys.has("FORMFEES");
}

const empty = (c) => c === null || c === undefined || String(c).trim() === "";

function paise(cell, label, problems) {
  if (empty(cell)) return 0;
  const text =
    typeof cell === "number"
      ? cell.toFixed(2)
      : String(cell).replace(/[₹\s]/g, "");
  if (text === "-" || text === "") return 0;
  try {
    const p = rupeesToPaise(text);
    if (p < 0) throw new Error("negative");
    return p;
  } catch {
    problems.push(`${label} "${cell}" is not a valid amount`);
    return 0;
  }
}

/** "13/11/2026", a Date cell or "2026-11-13" -> "2026-11-13", else null. */
export function parseDate(cell) {
  let y;
  let m;
  let d;
  if (cell instanceof Date && !Number.isNaN(cell.getTime())) {
    [y, m, d] = [
      cell.getUTCFullYear(),
      cell.getUTCMonth() + 1,
      cell.getUTCDate(),
    ];
  } else if (typeof cell === "string") {
    const t = cell.trim();
    let hit = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(t);
    if (hit) [d, m, y] = [Number(hit[1]), Number(hit[2]), Number(hit[3])];
    else if ((hit = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t)))
      [y, m, d] = hit.slice(1).map(Number);
  }
  if (!y || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const iso = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  // 31 February etc.
  return new Date(`${iso}T00:00:00Z`).getUTCDate() === d ? iso : null;
}

/**
 * @returns {{ fileError?: string,
 *   rows: { row:number, receiptNo:number, date:string, admissionNo:string|null, formSeq:number|null,
 *           heads:{oldPaise:number,newPaise:number,admissionPaise:number,formPaise:number,otherPaise:number},
 *           mode:'cash'|'online'|'bank'|'blank', bankText?:string, totalPaise:number }[],
 *   cancelled: { row:number, receiptNo:number }[],
 *   errors: { row:number, message:string }[] }}
 */
export function parseReceiptSheet(sheet, kind) {
  if (!Array.isArray(sheet) || sheet.length === 0)
    return {
      fileError: "The file is empty.",
      rows: [],
      cancelled: [],
      errors: [],
    };
  const map = FIELDS[kind];
  const fieldAt = sheet[0].map((h) => map[norm(h)]);
  const need = ["receiptNo", "date", "total"];
  if (need.some((f) => !fieldAt.includes(f)))
    return {
      fileError: `This is not the ${kind} receipt sheet. Columns RECEIPT NO, DATE and TOTAL RECEIVED are needed.`,
      rows: [],
      cancelled: [],
      errors: [],
    };
  const rows = [];
  const cancelled = [];
  const errors = [];
  for (let i = 1; i < sheet.length; i += 1) {
    const cells = sheet[i];
    const rowNo = i + 1;
    if (!cells || cells.every(empty)) continue;
    const raw = {};
    fieldAt.forEach((f, col) => {
      if (f && raw[f] === undefined) raw[f] = cells[col];
    });
    if (empty(raw.receiptNo)) continue; // the sheet's pre-filled blank rows
    const problems = [];
    const rcpt =
      typeof raw.receiptNo === "number"
        ? raw.receiptNo
        : Number(String(raw.receiptNo).trim());
    if (!Number.isInteger(rcpt) || rcpt <= 0 || rcpt >= 1_000_000) {
      errors.push({
        row: rowNo,
        message: `Receipt no "${raw.receiptNo}" is not a plain number`,
      });
      continue;
    }
    if (String(raw.date).trim().toUpperCase() === "CN") {
      cancelled.push({ row: rowNo, receiptNo: rcpt });
      continue;
    }
    const date = parseDate(raw.date);
    if (!date)
      problems.push(
        `Date "${raw.date instanceof Date ? "invalid" : raw.date}" is not a date (use dd/mm/yyyy)`,
      );
    const heads = {
      oldPaise: paise(raw.old, "OLD FEES", problems),
      newPaise: paise(
        raw.new,
        kind === "transport" ? "NEW FEES" : "SCHOOL FEES",
        problems,
      ),
      admissionPaise:
        kind === "school"
          ? paise(raw.admission, "ADMISSION FEES", problems)
          : 0,
      formPaise: kind === "school" ? paise(raw.form, "FORM FEES", problems) : 0,
      otherPaise:
        kind === "school" ? paise(raw.other, "T.C. / OTHER", problems) : 0,
    };
    const totalPaise = paise(raw.total, "TOTAL RECEIVED", problems);
    const sumPaise = Object.values(heads).reduce((a, b) => a + b, 0);
    if (!problems.length && sumPaise !== totalPaise)
      problems.push(
        `The fee columns add up to ${sumPaise / 100}, but TOTAL RECEIVED is ${totalPaise / 100}`,
      );
    if (!problems.length && totalPaise <= 0)
      problems.push("The amount is zero");
    const modeText = empty(raw.mode)
      ? ""
      : String(raw.mode).trim().toUpperCase();
    let mode;
    if (modeText === "") mode = "blank";
    else if (modeText === "CASH") mode = "cash";
    else if (modeText === "ONLINE" || modeText === "UPI") mode = "online";
    else mode = "bank"; // anything else names the bank that received the money (name or id)
    const bankText = mode === "bank" ? String(raw.mode).trim() : undefined;
    const sch = empty(raw.admissionNo)
      ? ""
      : String(raw.admissionNo).trim().replace(/\.0+$/, "");
    if (sch && !/^\d+$/.test(sch))
      problems.push(`SCH. NO. "${raw.admissionNo}" is not a scholar number`);
    const formText = empty(raw.formNo)
      ? ""
      : String(raw.formNo).trim().toUpperCase();
    const formHit = formText ? /^NEW\s*(\d+)$/.exec(formText) : null;
    if (formText && !formHit)
      problems.push(`FORM NO. "${raw.formNo}" is not like NEW93`);
    if (!sch && !formHit && !problems.length)
      problems.push("Neither SCH. NO. nor FORM NO. is given");
    if (problems.length) {
      errors.push({ row: rowNo, message: problems.join("; ") });
      continue;
    }
    rows.push({
      row: rowNo,
      receiptNo: rcpt,
      date,
      admissionNo: sch || null,
      formSeq: formHit ? Number(formHit[1]) : null,
      heads,
      mode,
      ...(bankText ? { bankText } : {}),
      totalPaise,
    });
  }
  return { rows, cancelled, errors };
}

/**
 * Rows with the same receipt number are ONE receipt paid in more than one mode (e.g. cash + online).
 * They must agree on date and student. Returns the receipts and the rows that could not be joined.
 */
const paymentOf = (r) => ({
  mode: r.mode,
  ...(r.bankText ? { bankText: r.bankText } : {}),
  amountPaise: r.totalPaise,
});

export function groupReceipts(rows) {
  const byNo = new Map();
  const errors = [];
  for (const r of rows) {
    const who = r.admissionNo ? `S${r.admissionNo}` : `F${r.formSeq}`;
    const g = byNo.get(r.receiptNo);
    if (!g) {
      byNo.set(r.receiptNo, {
        receiptNo: r.receiptNo,
        date: r.date,
        admissionNo: r.admissionNo,
        formSeq: r.formSeq,
        who,
        rows: [r.row],
        heads: { ...r.heads },
        payments: [paymentOf(r)],
        totalPaise: r.totalPaise,
      });
      continue;
    }
    if (g.date !== r.date || g.who !== who) {
      errors.push({
        row: r.row,
        message: `Receipt no ${r.receiptNo} appears again with a different ${g.date !== r.date ? "date" : "student"} (first in row ${g.rows[0]})`,
      });
      g.broken = true;
      continue;
    }
    g.rows.push(r.row);
    for (const k of Object.keys(g.heads)) g.heads[k] += r.heads[k];
    const same = g.payments.find(
      (p) =>
        p.mode === r.mode &&
        (p.bankText ?? "").toLowerCase() === (r.bankText ?? "").toLowerCase(),
    );
    if (same) same.amountPaise += r.totalPaise;
    else g.payments.push(paymentOf(r));
    g.totalPaise += r.totalPaise;
  }
  const receipts = [...byNo.values()].filter((g) => {
    if (!g.broken) return true;
    errors.push({
      row: g.rows[0],
      message: `Receipt no ${g.receiptNo} has conflicting rows, so it was not imported`,
    });
    return false;
  });
  return { receipts, errors };
}

/** 12:00 noon IST of the day, so the receipt lands on that day in the cashbook. */
export const issuedAtOf = (date) =>
  new Date(istStartOfDay(date).getTime() + 12 * 3600_000);

export const importKey = (kind, receiptNo) => `import:${kind}:${receiptNo}`;
export const importNumber = (kind, receiptNo) =>
  `IMP-${SERIES[kind]}-${receiptNo}`;
