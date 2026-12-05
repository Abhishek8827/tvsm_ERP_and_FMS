import {
  EMPLOYEE_GROUP_LABEL,
  MONTH_NAMES,
  formatINR,
  rupeesInWords,
} from "@erp/shared";
import { LETTERHEAD_CSS, letterheadHtml } from "./letterhead.js";

const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c],
  );
const days = (n) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
const monthTitle = (month) =>
  `${MONTH_NAMES[Number(month.slice(5)) - 1]} ${month.slice(0, 4)}`;

export const SLIP_CSS = `${LETTERHEAD_CSS}
@page { size: A4; margin: 12mm; }
body { font-family: Arial, sans-serif; font-size: 12px; color: #111; margin: 0; }
.slip { page-break-after: always; break-after: page; }
.slip:last-child { page-break-after: auto; break-after: auto; }
h1 { text-align: center; font-size: 16px; margin: 6px 0 10px; }
table { width: 100%; border-collapse: collapse; margin-bottom: 10px; }
th, td { border: 1px solid #999; padding: 4px 6px; text-align: left; }
td.r, th.r { text-align: right; }
.k { width: 20%; background: #f3f3f3; font-weight: 600; }
tfoot td { font-weight: 700; background: #f3f3f3; }
.words { margin: 8px 0 28px; font-weight: 600; }
.sign { display: flex; justify-content: space-between; margin-top: 40px; font-size: 11px; }
.sign span { border-top: 1px solid #555; padding-top: 3px; min-width: 150px; text-align: center; }
.note { font-size: 10px; color: #555; margin-top: 10px; }
`;

/** One salary slip (A4) from a finalised payroll row. */
export function salarySlipHtml(row, month) {
  const s = row.summary;
  const line = (label, paise, sign = "") =>
    paise
      ? `<tr><td>${esc(label)}</td><td class="r">${sign}${esc(formatINR(paise))}</td></tr>`
      : "";
  const absent = s.absentDays + s.leaveDays;
  const words = s.netPaise >= 0 ? rupeesInWords(s.netPaise) : "";
  return `<section class="slip">${letterheadHtml()}
<h1>Salary Slip - ${esc(monthTitle(month))}</h1>
<table><tbody>
<tr><td class="k">Name</td><td>${esc(row.name)}</td><td class="k">Employee code</td><td>${esc(row.empCode)}</td></tr>
<tr><td class="k">Designation</td><td>${esc(row.designation)}</td><td class="k">Group</td><td>${esc(EMPLOYEE_GROUP_LABEL[row.group] ?? row.group)}</td></tr>
<tr><td class="k">Bank account</td><td>${row.bankLast4 ? `XXXXXX${esc(row.bankLast4)}` : "-"}</td><td class="k">Days in month</td><td>${s.daysInMonth}</td></tr>
</tbody></table>
<table><thead><tr><th colspan="4">Attendance</th></tr></thead><tbody>
<tr><td class="k">Present</td><td>${s.fullDays}</td><td class="k">Half days</td><td>${s.halfDays}</td></tr>
<tr><td class="k">Absent</td><td>${absent}</td><td class="k">Late coming (LC)</td><td>${s.lcCount}</td></tr>
<tr><td class="k">Casual leave used</td><td>${s.clUsed}</td><td class="k">Total days cut</td><td>${days(s.deductionDays)}</td></tr>
</tbody></table>
<table><thead><tr><th>Earnings and deductions</th><th class="r">Amount</th></tr></thead><tbody>
<tr><td>Gross salary</td><td class="r">${esc(formatINR(s.grossPaise))}</td></tr>
${line(`Less: salary cut for ${days(s.deductionDays)} day(s)`, s.grossPaise - s.earnedPaise, "- ")}
<tr><td>Earned salary</td><td class="r">${esc(formatINR(s.earnedPaise))}</td></tr>
${line("Less: ESIC", s.esiPaise, "- ")}
${line("Add: unused casual leave paid", s.clEncashPaise, "+ ")}
${line("Add: extras", s.extrasPaise, "+ ")}
${line("Less: advances", s.advancesPaise, "- ")}
</tbody><tfoot><tr><td>Net payable</td><td class="r">${esc(formatINR(s.netPaise))}</td></tr></tfoot></table>
${words ? `<div class="words">${esc(words)}</div>` : ""}
<div class="sign"><span>Employee</span><span>Accountant</span><span>Principal</span></div>
<div class="note">This slip was prepared from the finalised payroll of ${esc(monthTitle(month))}.</div>
</section>`;
}

/** Every slip of the month, one A4 page each. Rows that have no amount are skipped. */
export const allSlipsHtml = (rows, month) =>
  rows
    .filter((r) => r.summary && r.summary.netPaise !== null)
    .map((r) => salarySlipHtml(r, month))
    .join("");
