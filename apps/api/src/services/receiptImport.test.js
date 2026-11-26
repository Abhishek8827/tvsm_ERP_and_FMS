import { describe, expect, it } from "vitest";
import {
  groupReceipts,
  importKey,
  importNumber,
  parseDate,
  parseReceiptSheet,
  sheetFits,
} from "./receiptImport.js";

const SCHOOL_HEAD = ['S.NO.', 'RECEIPT NO', 'DATE', 'SCH. NO.', 'FORM NO.', 'STUDENTS NAME', 'CLASS', 'FORM FEES', 'ADMISSION FEES', 'SCHOOL FEES', 'OLD FEES', 'T.C. / OTHER', 'MODE', 'TOTAL RECEIVED', 'DUE ON RECEIPT']; // prettier-ignore
const TRANSPORT_HEAD = ['S. NO.', 'RECEIPT NO', 'DATE', 'SCH. NO.', 'FORM NO.', 'STUDENTS NAME', 'CLASS', 'VILLAGE', 'NEW FEES', 'OLD FEES', 'PAYMENT MODE', 'TOTAL RECEIVED']; // prettier-ignore
const d = (s) => new Date(`${s}T00:00:00Z`);
// school row: [sno, rcpt, date, sch, form, name, class, form, adm, school, old, other, mode, total]
const srow = (o) => [null, o.no, o.date ?? d('2026-04-01'), 'sch' in o ? o.sch : 793, o.form ?? null, '-', '-', o.formFee ?? null, o.adm ?? null, o.school ?? null, o.old ?? null, o.other ?? null, 'mode' in o ? o.mode : 'CASH', o.total]; // prettier-ignore

describe("parseDate", () => {
  it("reads Date cells, dd/mm/yyyy and ISO; rejects typos and impossible days", () => {
    expect(parseDate(d("2026-04-01"))).toBe("2026-04-01");
    expect(parseDate("13/11/2026")).toBe("2026-11-13");
    expect(parseDate("2026-11-13")).toBe("2026-11-13");
    expect(parseDate("13/112026")).toBeNull();
    expect(parseDate("31/02/2026")).toBeNull();
    expect(parseDate(null)).toBeNull();
  });
});

describe("sheetFits", () => {
  it("tells the school sheet from the transport sheet", () => {
    expect(sheetFits([SCHOOL_HEAD], "school")).toBe(true);
    expect(sheetFits([SCHOOL_HEAD], "transport")).toBe(false);
    expect(sheetFits([TRANSPORT_HEAD], "transport")).toBe(true);
    expect(sheetFits([TRANSPORT_HEAD], "school")).toBe(false);
    expect(sheetFits([["A", "B"]], "school")).toBe(false);
  });
});

describe("parseReceiptSheet (school)", () => {
  const parse = (...rows) =>
    parseReceiptSheet([SCHOOL_HEAD, ...rows], "school");

  it("reads a normal row: receipt no, date, scholar no, heads in paise, mode", () => {
    const r = parse(srow({ no: 1948, school: 1200, total: 1200 }));
    expect(r.errors).toEqual([]);
    expect(r.rows).toEqual([
      expect.objectContaining({
        receiptNo: 1948,
        date: "2026-04-01",
        admissionNo: "793",
        mode: "cash",
        totalPaise: 120000,
        heads: expect.objectContaining({ newPaise: 120000 }),
      }),
    ]);
  });
  it('reads amounts written as text: "1,200", "₹ 600.00", "-"', () => {
    const r = parse(
      srow({ no: 1, school: "1,200", other: "-", total: "₹ 1,200.00" }),
    );
    expect(r.errors).toEqual([]);
    expect(r.rows[0].totalPaise).toBe(120000);
  });
  it("skips the sheet's empty pre-filled rows without calling them errors", () => {
    const r = parse([
      5,
      null,
      null,
      null,
      null,
      "-",
      "-",
      null,
      null,
      null,
      null,
      null,
      null,
      0,
    ]);
    expect(r.rows).toEqual([]);
    expect(r.errors).toEqual([]);
  });
  it("CN rows are cancelled receipts: listed by number, never imported", () => {
    const r = parse([
      834,
      2769,
      "CN",
      "CN",
      null,
      "-",
      "-",
      null,
      null,
      "CANCEL",
      null,
      null,
      null,
      0,
    ]);
    expect(r.cancelled).toEqual([{ row: 2, receiptNo: 2769 }]);
    expect(r.rows).toEqual([]);
    expect(r.errors).toEqual([]);
  });
  it("a date typo, a text receipt number and a total that does not add up are row errors", () => {
    const r = parse(
      srow({ no: 3077, date: "13/112026", school: 1540, total: 1540 }),
      srow({ no: "s-2417", school: 100, total: 100 }),
      srow({ no: 7, school: 1000, total: 900 }),
    );
    expect(r.rows).toEqual([]);
    expect(r.errors.map((e) => e.row)).toEqual([2, 3, 4]);
    expect(r.errors[0].message).toMatch(/not a date/);
    expect(r.errors[1].message).toMatch(/not a plain number/);
    expect(r.errors[2].message).toMatch(/add up/);
  });
  it("mode: CASH, ONLINE and blank are understood; any other text is taken as a bank name or id", () => {
    const r = parse(
      srow({ no: 1, school: 100, total: 100, mode: "online" }),
      srow({ no: 2, school: 100, total: 100, mode: null }),
      srow({ no: 3, school: 100, total: 100, mode: "CHEQUE" }),
    );
    expect(r.rows.map((x) => x.mode)).toEqual(["online", "blank", "bank"]);
    expect(r.rows[2].bankText).toBe("CHEQUE");
    expect(r.errors).toEqual([]);
  });
  it("needs a scholar number or a form number like NEW93", () => {
    const r = parse(
      srow({ no: 1, sch: null, form: "NEW93", formFee: 100, total: 100 }),
      srow({ no: 2, sch: null, form: null, school: 100, total: 100 }),
      srow({ no: 3, sch: "abc", school: 100, total: 100 }),
      srow({ no: 4, sch: null, form: "X9", school: 100, total: 100 }),
    );
    expect(r.rows[0]).toMatchObject({ admissionNo: null, formSeq: 93 });
    expect(r.errors.map((e) => e.row)).toEqual([3, 4, 5]);
  });
  it("a sheet without the receipt columns is refused as a whole", () => {
    expect(
      parseReceiptSheet(
        [
          ["A", "B"],
          [1, 2],
        ],
        "school",
      ).fileError,
    ).toMatch(/not the school receipt sheet/);
    expect(parseReceiptSheet([], "school").fileError).toMatch(/empty/);
  });
});

describe("parseReceiptSheet (transport)", () => {
  it("reads NEW FEES / OLD FEES / PAYMENT MODE", () => {
    const r = parseReceiptSheet(
      [
        TRANSPORT_HEAD,
        [
          1,
          639,
          d("2026-04-01"),
          793,
          null,
          "-",
          "-",
          "-",
          null,
          600,
          "CASH",
          600,
        ],
      ],
      "transport",
    );
    expect(r.errors).toEqual([]);
    expect(r.rows[0]).toMatchObject({
      receiptNo: 639,
      mode: "cash",
      heads: expect.objectContaining({ oldPaise: 60000, newPaise: 0 }),
    });
  });
});

describe("groupReceipts", () => {
  const row = (extra) => ({ row: 2, receiptNo: 1956, date: '2026-04-01', admissionNo: '115', formSeq: null, heads: { oldPaise: 300000, newPaise: 0, admissionPaise: 0, formPaise: 0, otherPaise: 0 }, mode: 'cash', totalPaise: 300000, ...extra }); // prettier-ignore
  it("one number in two rows (cash + online) is ONE receipt with two payments", () => {
    const g = groupReceipts([
      row({}),
      row({
        row: 3,
        heads: {
          oldPaise: 200000,
          newPaise: 0,
          admissionPaise: 0,
          formPaise: 0,
          otherPaise: 0,
        },
        mode: "online",
        totalPaise: 200000,
      }),
    ]);
    expect(g.errors).toEqual([]);
    expect(g.receipts).toHaveLength(1);
    expect(g.receipts[0]).toMatchObject({
      totalPaise: 500000,
      heads: { oldPaise: 500000 },
    });
    expect(g.receipts[0].payments).toEqual([
      { mode: "cash", amountPaise: 300000 },
      { mode: "online", amountPaise: 200000 },
    ]);
  });
  it("the same number for another student or date is refused (the whole receipt is left out)", () => {
    const g = groupReceipts([row({}), row({ row: 3, admissionNo: "999" })]);
    expect(g.receipts).toEqual([]);
    expect(g.errors.length).toBe(2);
  });
});

describe("import keys and numbers", () => {
  it("are kept apart for school and transport and never look like live numbers", () => {
    expect(importKey("school", 639)).not.toBe(importKey("transport", 639));
    expect(importNumber("school", 1948)).toBe("IMP-S-1948");
    expect(importNumber("transport", 639)).toBe("IMP-T-639");
  });
});
