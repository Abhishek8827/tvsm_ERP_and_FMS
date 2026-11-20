import { daysInMonth } from "@erp/shared";

// Reads the monthly e-Time Office "Monthly Performance Report" PDF.
// Layout (one block per employee, 3 blocks a page): a header line (Empcode, Name, Present, WO,
// HL, LV, Absent ...), a row of day numbers, then rows IN / OUT / WORK / Break / OT / Status with
// one column per day. We read the text with its page position and put each value in the day
// column it sits under, so a blank or shifted cell never moves the other days.

const MONTHS = ["january","february","march","april","may","june","july","august","september","october","november","december"]; // prettier-ignore
const ROW_LABELS = ["IN", "OUT", "WORK", "Break", "OT", "Status"];
export const KNOWN_STATUS = ["P", "A", "P/2", "WO", "HL", "LV"];
const HEADER_FIELDS = { Present: "present", WO: "weekOff", HL: "holiday", LV: "leave", Absent: "absent" }; // prettier-ignore
const MAX_PAGES = 60;

const center = (i) => i.x + (i.w ?? 0) / 2;
const text = (i) => String(i.str ?? "").trim();
const time = (s) => (/^\d{2}:\d{2}$/.test(s) ? s : null);

/** "October-2026" -> "2026-10" (null when it is not a month name). */
export function parseReportMonth(s) {
  const m = /^([A-Za-z]+)\s*-\s*(\d{4})$/.exec(String(s ?? "").trim());
  const idx = m ? MONTHS.indexOf(m[1].toLowerCase()) : -1;
  return idx < 0 ? null : `${m[2]}-${String(idx + 1).padStart(2, "0")}`;
}

/** What the day statuses add up to, to compare with the totals printed in the header. */
export function countStatuses(days) {
  const c = { present: 0, weekOff: 0, holiday: 0, leave: 0, absent: 0 };
  for (const d of days) {
    if (d.status === "P") c.present += 1;
    else if (d.status === "P/2") {
      // e-Time counts a half day as half present and half absent.
      c.present += 0.5;
      c.absent += 0.5;
    } else if (d.status === "WO") c.weekOff += 1;
    else if (d.status === "HL") c.holiday += 1;
    else if (d.status === "LV") c.leave += 1;
    else if (d.status === "A") c.absent += 1;
  }
  return c;
}

function parseBlock(items, emp, lower, page) {
  const problems = [];
  const inBlock = items.filter(
    (i) => i.y <= emp.y + 4 && i.y > lower && text(i) !== "",
  );
  const head = inBlock
    .filter((i) => Math.abs(i.y - emp.y) <= 4)
    .sort((a, b) => a.x - b.x);
  const after = (label) => {
    const k = head.findIndex((i) => text(i) === label);
    return k >= 0 && head[k + 1] ? text(head[k + 1]) : null;
  };
  const nameFrom = head.findIndex((i) => text(i) === "Name");
  const nameTo = head.findIndex((i) => text(i) === "Present");
  const name = nameFrom >= 0 ? head.slice(nameFrom + 1, nameTo > nameFrom ? nameTo : undefined).map(text).join(" ") : ""; // prettier-ignore
  const empCode = after("Empcode");
  const header = {};
  for (const [label, key] of Object.entries(HEADER_FIELDS)) {
    const v = after(label);
    header[key] = v !== null && /^\d+(\.\d+)?$/.test(v) ? Number(v) : null;
  }
  const who = `${empCode ?? "?"} ${name}`.trim();
  if (!empCode)
    problems.push(`Page ${page}: an employee block has no Empcode.`);

  const dayItems = inBlock
    .filter(
      (i) =>
        /^\d{1,2}$/.test(text(i)) &&
        i.y < emp.y - 8 &&
        i.y > emp.y - 24 &&
        i.x > 70,
    )
    .sort((a, b) => a.x - b.x);
  const cols = dayItems.map((i) => ({ day: Number(text(i)), cx: center(i) }));
  const rows = {};
  for (const l of inBlock)
    if (l.x < 70 && ROW_LABELS.includes(text(l)) && !(text(l) in rows))
      rows[text(l)] = l.y;
  for (const r of ["IN", "OUT", "Status"])
    if (!(r in rows))
      problems.push(`Page ${page}, ${who}: the "${r}" row was not found.`);
  if (!cols.length)
    problems.push(`Page ${page}, ${who}: the day numbers were not found.`);

  const days = [];
  if (!problems.length) {
    const width =
      cols.length > 1 ? (cols.at(-1).cx - cols[0].cx) / (cols.length - 1) : 20;
    const cell = (row, col) => {
      let best = null;
      for (const i of inBlock) {
        if (i.x < 70 || Math.abs(i.y - rows[row]) > 7.5) continue;
        const d = Math.abs(center(i) - col.cx);
        if (d <= width * 0.6 && (!best || d < best.d)) best = { d, s: text(i) };
      }
      return best?.s ?? null;
    };
    for (const col of cols) {
      const status = cell("Status", col);
      if (status === null)
        problems.push(`Page ${page}, ${who}: day ${col.day} has no status.`);
      days.push({
        day: col.day,
        in: time(cell("IN", col) ?? ""),
        out: time(cell("OUT", col) ?? ""),
        status,
      });
    }
  }
  return { empCode, name, header, days, problems };
}

/**
 * pages: [{ items: [{ str, x, y, w }] }] (what the PDF reader returns). Returns
 * { month: "2026-10" | null, employees: [{ empCode, name, header, days, warnings }], problems }.
 * `problems` mean the file cannot be trusted (nothing should be saved); `warnings` on an
 * employee are softer (e.g. our status count differs from the printed total).
 */
export function parseEtimeItems(pages) {
  const problems = [];
  const employees = [];
  let month = null;
  pages.forEach((p, idx) => {
    const page = idx + 1;
    const items = p.items;
    const rm = items.find((i) => text(i) === "Report Month");
    if (rm) {
      const val = items
        .filter(
          (i) => text(i) !== "" && Math.abs(i.y - rm.y) <= 4 && i.x > rm.x,
        )
        .sort((a, b) => a.x - b.x)[0];
      const m = parseReportMonth(val ? text(val) : "");
      if (!m)
        problems.push(
          `Page ${page}: the report month "${val ? text(val) : ""}" is not readable.`,
        );
      else if (month && month !== m)
        problems.push(`Page ${page}: the report month ${m} differs from ${month} on an earlier page.`); // prettier-ignore
      else month = m;
    }
    const emps = items
      .filter((i) => text(i) === "Empcode")
      .sort((a, b) => b.y - a.y);
    emps.forEach((emp, k) => {
      const lower = emps[k + 1] ? emps[k + 1].y + 8 : -Infinity;
      const b = parseBlock(items, emp, lower, page);
      problems.push(...b.problems);
      employees.push({
        empCode: b.empCode,
        name: b.name,
        header: b.header,
        days: b.days,
        warnings: [],
      });
    });
  });
  if (!employees.length) problems.push("No employee was found. Is this the e-Time Office Monthly Performance Report?"); // prettier-ignore
  if (!month && employees.length)
    problems.push("The report month was not found in the file.");

  const seen = new Set();
  for (const e of employees) {
    if (e.empCode && seen.has(e.empCode))
      problems.push(`Empcode ${e.empCode} appears more than once in the file.`);
    seen.add(e.empCode);
    if (month && e.days.length) {
      const n = daysInMonth(month);
      const nums = e.days.map((d) => d.day);
      if (e.days.length !== n || nums.some((d, i) => d !== i + 1))
        problems.push(
          `${e.empCode} ${e.name}: found ${e.days.length} day columns, expected days 1 to ${n}.`,
        );
      const counted = countStatuses(e.days);
      for (const k of Object.keys(counted))
        if (e.header[k] !== null && e.header[k] !== counted[k])
          e.warnings.push(
            `Header says ${k} ${e.header[k]} but the days add up to ${counted[k]}.`,
          );
      const odd = [
        ...new Set(
          e.days
            .map((d) => d.status)
            .filter((s) => s && !KNOWN_STATUS.includes(s)),
        ),
      ];
      if (odd.length)
        e.warnings.push(`Unknown status in the file: ${odd.join(", ")}.`);
    }
  }
  return { month, employees, problems };
}

/** Reads the PDF bytes into pages of positioned text. Throws an Error with a plain message. */
export async function extractPdfPages(buffer) {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  let doc;
  try {
    doc = await pdfjs.getDocument({
      data: new Uint8Array(buffer),
      useSystemFonts: true,
      isEvalSupported: false,
      verbosity: 0,
    }).promise;
  } catch {
    throw new Error("This file is not a readable PDF.");
  }
  try {
    if (doc.numPages > MAX_PAGES)
      throw new Error(`The PDF has too many pages (${doc.numPages}).`);
    const pages = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const tc = await page.getTextContent();
      pages.push({
        items: tc.items
          .filter((i) => typeof i.str === "string")
          .map((i) => ({
            str: i.str,
            x: i.transform[4],
            y: i.transform[5],
            w: i.width,
          })),
      });
    }
    return pages;
  } finally {
    await doc.destroy();
  }
}

export async function parseEtimePdf(buffer) {
  return parseEtimeItems(await extractPdfPages(buffer));
}
