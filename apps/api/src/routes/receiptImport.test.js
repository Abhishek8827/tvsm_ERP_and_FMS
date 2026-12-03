import request from "supertest";
import writeXlsxFile from "write-excel-file/node";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildCharges } from "@erp/shared";
import { createApp } from "../app.js";
import { loadEnv } from "../config/env.js";
import { createLogger } from "../utils/logger.js";

const TENANT = "tvsm";
const env = loadEnv({
  MONGODB_URI: "mongodb://unused",
  NODE_ENV: "test",
  DEFAULT_TENANT_ID: TENANT,
});
const users = Object.fromEntries(
  ['admin', 'principal', 'cashier'].map((r) => [r, { _id: r, firebaseUid: r, email: `${r}@x.com`, name: r, role: r, tenantId: TENANT, isActive: true }]),
); // prettier-ignore
const rs = (n) => n * 100;
const SCHOOL_HEAD = ['S.NO.', 'RECEIPT NO', 'DATE', 'SCH. NO.', 'FORM NO.', 'STUDENTS NAME', 'CLASS', 'FORM FEES', 'ADMISSION FEES', 'SCHOOL FEES', 'OLD FEES', 'T.C. / OTHER', 'MODE', 'TOTAL RECEIVED']; // prettier-ignore
const TRANSPORT_HEAD = ['RECEIPT NO', 'DATE', 'SCH. NO.', 'FORM NO.', 'STUDENTS NAME', 'CLASS', 'VILLAGE', 'NEW FEES', 'OLD FEES', 'PAYMENT MODE', 'TOTAL RECEIVED']; // prettier-ignore
const d = (s) => new Date(`${s}T00:00:00Z`);
const srow = (no, date, sch, school, mode, extra = {}) => [null, no, d(date), sch, extra.form ?? null, '-', '-', null, null, school, extra.old ?? null, null, mode, school + (extra.old ?? 0)]; // prettier-ignore
const trow = (no, date, sch, fee, mode) => [no, d(date), sch, null, '-', '-', '-', fee, null, mode, fee]; // prettier-ignore

let saved; // receipts the fake store "saved"
let banks;
let audit;
function build() {
  saved = [];
  audit = [];
  banks = [{ _id: "b1", name: "IDFC First" }];
  const charges = buildCharges({ fy: '2026-27', classFee: { tuition: rs(1000), admission: 0, form: 0 } }).map((c, i) => ({ _id: `c${i}`, head: c.head, period: c.period, dueDate: c.dueDate, amountPaise: c.amount })); // prettier-ignore
  const auth = {
    verifyToken: async (t) => ({ uid: t, role: t, tenantId: TENANT }),
    sessionStore: { isClosed: async () => false, openFys: async () => [] },
    userStore: {
      findByFirebaseUid: async (_t, uid) => users[uid],
      touchLogin: async () => {},
    },
    auditStore: { append: async (e) => audit.push(e) },
    moneyStore: { listBanks: async () => banks },
    feeStore: { get: async () => null },
    studentStore: {
      idsByAdmissionNo: async (_t, nos) =>
        new Map(
          nos
            .filter((x) => ["793", "115"].includes(x))
            .map((x) => [x, `id${x}`]),
        ),
      findById: async (_t, id) => ({
        _id: id,
        admissionNo: id.slice(2),
        name: "Stu",
        classKey: "6",
      }),
    },
    admissionStore: { studentIdsByFormSeq: async (_t, _fy, seqs) => new Map(seqs.map((s) => [s, s === 93 ? 'id115' : null]).filter(([s]) => s === 93 || s === 94)) }, // prettier-ignore
    chargeStore: { listForStudent: async () => charges },
    receiptStore: {
      listForStudent: async () => [],
      importedKeys: async (_t, keys) =>
        new Set(keys.filter((k) => saved.some((r) => r.idempotencyKey === k))),
      issueImported: async (a) => {
        const old = saved.find((r) => r.idempotencyKey === a.idempotencyKey);
        if (old) return { receipt: old, replay: true };
        const doc = {
          ...(await a.build([])),
          idempotencyKey: a.idempotencyKey,
          number: a.number,
          importedNo: a.importedNo,
          seq: 1_000_000 + a.importedNo,
          kind: a.kind,
          studentId: a.studentId,
        };
        saved.push(doc);
        return { receipt: doc, replay: false };
      },
    },
  };
  return createApp(env, createLogger("silent"), auth);
}
const as = (t) => ({ Authorization: `Bearer ${t}` });
const send = (app, buf, kind, commit, who = "admin") =>
  request(app)
    .post(`/api/receipt-import?kind=${kind}&commit=${commit}`)
    .set(as(who))
    .set("Content-Type", "application/octet-stream")
    .send(buf);
const school = (rows) =>
  writeXlsxFile([SCHOOL_HEAD, ...rows], {
    dateFormat: "dd/mm/yyyy",
  }).toBuffer();

describe("Import old receipts", () => {
  beforeEach(
    () =>
      vi.useFakeTimers({ toFake: ["Date"] }) &&
      vi.setSystemTime(new Date("2026-11-14T10:00:00+05:30")),
  );
  afterEach(() => vi.useRealTimers());

  it("only the Admin may import (Principal and Cashier get 403)", async () => {
    const app = build();
    const buf = await school([srow(1948, "2026-04-01", 793, 1200, "CASH")]);
    for (const who of ["principal", "cashier"])
      expect((await send(app, buf, "school", "true", who)).status).toBe(403);
    expect(saved).toEqual([]);
  });

  it("preview saves nothing; commit saves the receipt with its OLD number, series and date", async () => {
    const app = build();
    const buf = await school([srow(1948, "2026-04-01", 793, 1200, "CASH")]);
    const p = await send(app, buf, "school", "false");
    expect(p.status).toBe(200);
    expect(p.body).toMatchObject({
      committed: false,
      ready: 1,
      created: 0,
      errorCount: 0,
      totalPaise: rs(1200),
    });
    expect(saved).toEqual([]);
    const c = await send(app, buf, "school", "true");
    expect(c.body).toMatchObject({ committed: true, created: 1 });
    expect(saved[0]).toMatchObject({
      number: "IMP-S-1948",
      seq: 1_001_948,
      kind: "school",
      mode: "cash",
      totalPaise: rs(1200),
    });
    expect(saved[0].issuedAt.toISOString()).toBe("2026-04-01T06:30:00.000Z"); // noon IST on 1 April
    expect(audit.some((a) => a.entity === "receipt_import")).toBe(true);
  });

  it("the same file twice changes nothing the second time", async () => {
    const app = build();
    const buf = await school([srow(1948, "2026-04-01", 793, 1200, "CASH")]);
    await send(app, buf, "school", "true");
    const again = await send(app, buf, "school", "true");
    expect(again.body).toMatchObject({
      created: 0,
      alreadyImported: 1,
      ready: 0,
    });
    expect(saved).toHaveLength(1);
  });

  it("picks the right sheet out of a workbook that holds both, and keeps transport apart", async () => {
    const app = build();
    const buf = await writeXlsxFile(
      [
        {
          sheet: "SCHOOL RECEIPT",
          dateFormat: "dd/mm/yyyy",
          data: [SCHOOL_HEAD, srow(639, "2026-04-01", 793, 1000, "CASH")],
        },
        {
          sheet: "TRANSPORT RECEIPT",
          dateFormat: "dd/mm/yyyy",
          data: [TRANSPORT_HEAD, trow(639, "2026-04-01", 793, 600, "CASH")],
        },
      ],
      { dateFormat: "dd/mm/yyyy" },
    ).toBuffer();
    await send(app, buf, "school", "true");
    const t = await send(app, buf, "transport", "true");
    expect(t.body.created).toBe(0); // the fake has no transport charges; the point is below
    expect(saved.map((r) => r.number)).toEqual(["IMP-S-639"]);
    expect(t.body.errors[0].message).toMatch(/Receipt 639/); // reported, not silently dropped
    expect(t.body.kind).toBe("transport");
  });

  it("ONLINE goes to the IDFC bank; with no IDFC account the receipt is refused with the reason", async () => {
    const app = build();
    const buf = await school([srow(1, "2026-04-02", 793, 1000, "ONLINE")]);
    await send(app, buf, "school", "true");
    expect(saved[0]).toMatchObject({
      mode: "upi",
      bankId: "b1",
      payments: [
        expect.objectContaining({
          mode: "upi",
          bankId: "b1",
          amountPaise: rs(1000),
        }),
      ],
    });
    saved.length = 0;
    banks.length = 0;
    const r = await send(app, buf, "school", "true");
    expect(r.body.created).toBe(0);
    expect(r.body.notices[0]).toMatch(/IDFC/);
    expect(r.body.errors[0].message).toMatch(/IDFC/);
  });

  it("a MODE that is a bank's name (any case) or id goes to that bank; an unknown one is refused with the reason", async () => {
    const app = build();
    banks.push(
      { _id: "b2", name: "SBI Main" },
      { _id: "b3", name: "SBI Main" },
    );
    banks.push({ _id: "b4", name: "HDFC" });
    const buf = await school([
      srow(1, "2026-04-02", 793, 1000, "hdfc"),
      srow(2, "2026-04-02", 793, 1000, "b4"),
      srow(3, "2026-04-02", 793, 1000, "Canara"),
      srow(4, "2026-04-02", 793, 1000, "SBI Main"), // two banks share this name: ambiguous
    ]);
    const r = await send(app, buf, "school", "true");
    expect(r.body.created).toBe(2);
    expect(saved.map((x) => x.bankId)).toEqual(["b4", "b4"]);
    expect(r.body.errors.map((e) => e.message).join(" ")).toMatch(
      /Canara.*not CASH, ONLINE/,
    );
    expect(r.body.errors).toHaveLength(2);
  });

  it("cash + online with one number becomes ONE split receipt", async () => {
    const app = build();
    const buf = await school([
      srow(1956, "2026-04-03", 115, 1000, "CASH"),
      srow(1956, "2026-04-03", 115, 1000, "ONLINE"),
    ]);
    const r = await send(app, buf, "school", "true");
    expect(r.body).toMatchObject({ created: 1, receiptsInFile: 1 });
    expect(saved[0]).toMatchObject({ mode: "split", totalPaise: rs(2000) });
    expect(saved[0].payments.map((p) => p.mode)).toEqual(["cash", "upi"]);
  });

  it('a receipt before 1 April with no MODE is "prior": it credits the student but is not cash or bank', async () => {
    const app = build();
    const buf = await school([srow(10, "2026-03-20", 793, 1000, null)]);
    const r = await send(app, buf, "school", "true");
    expect(r.body.created).toBe(1);
    expect(saved[0].mode).toBe("prior");
    expect(saved[0].payments).toBeUndefined();
  });

  it("a blank MODE after 1 April, and cash dated before 1 April, are refused", async () => {
    const app = build();
    const buf = await school([
      srow(11, "2026-06-02", 793, 1000, null),
      srow(12, "2026-03-20", 793, 1000, "CASH"),
    ]);
    const r = await send(app, buf, "school", "true");
    expect(r.body.created).toBe(0);
    expect(r.body.errors.map((e) => e.message).join("|")).toMatch(
      /MODE is empty.*\|.*closed session/,
    );
  });

  it("unknown scholar no, future date, text receipt number and a bad date are row errors; good rows still import", async () => {
    const app = build();
    const buf = await school([
      srow(20, "2026-04-05", 793, 1000, "CASH"),
      srow(21, "2026-04-05", 99999, 1000, "CASH"),
      srow(22, "2026-12-25", 793, 1000, "CASH"),
      [
        null,
        "s-2417",
        d("2026-04-06"),
        793,
        null,
        "-",
        "-",
        null,
        null,
        100,
        null,
        null,
        "CASH",
        100,
      ],
      [
        null,
        3077,
        "13/112026",
        793,
        null,
        "-",
        "-",
        null,
        null,
        100,
        null,
        null,
        "CASH",
        100,
      ],
    ]);
    const r = await send(app, buf, "school", "true");
    expect(r.body.created).toBe(1);
    expect(r.body.errorCount).toBe(4);
    const text = r.body.errors.map((e) => e.message).join("|");
    expect(text).toMatch(/99999 is not in the system/);
    expect(text).toMatch(/has not come yet/);
    expect(text).toMatch(/not a plain number/);
    expect(text).toMatch(/not a date/);
  });

  it("a form-only row finds the student through the admission form; an unadmitted or unknown form is an error", async () => {
    const app = build();
    const buf = await school([
      srow(30, "2026-04-07", null, 1000, "CASH", { form: "NEW93" }),
      srow(31, "2026-04-07", null, 1000, "CASH", { form: "NEW94" }),
      srow(32, "2026-04-07", null, 1000, "CASH", { form: "NEW95" }),
    ]);
    const r = await send(app, buf, "school", "true");
    expect(r.body.created).toBe(1);
    expect(saved[0].studentId).toBe("id115");
    const text = r.body.errors.map((e) => e.message).join("|");
    expect(text).toMatch(/NEW94 .* not admitted yet/);
    expect(text).toMatch(/NEW95 .* not in the system/);
  });

  it("an amount bigger than the pending fees is reported and nothing wrong is saved", async () => {
    const app = build();
    const buf = await school([srow(40, "2026-04-08", 793, 50000, "CASH")]); // far above the 12 months
    const r = await send(app, buf, "school", "true");
    expect(r.body.created).toBe(0);
    expect(r.body.errors[0].message).toMatch(/Receipt 40/);
    expect(saved).toEqual([]);
  });

  it("CN rows are listed as cancelled and not imported; the audit entry keeps their numbers", async () => {
    const app = build();
    const buf = await school([
      srow(50, "2026-04-09", 793, 1000, "CASH"),
      [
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
      ],
    ]);
    const r = await send(app, buf, "school", "true");
    expect(r.body.cancelled).toEqual([2769]);
    expect(saved).toHaveLength(1);
    expect(
      audit.find((a) => a.entity === "receipt_import").newValue
        .cancelledNumbers,
    ).toEqual([2769]);
  });

  it("a wrong file (no receipt columns) or no file is a clear 400", async () => {
    const app = build();
    const wrong = await writeXlsxFile([
      ["A", "B"],
      [1, 2],
    ]).toBuffer();
    expect((await send(app, wrong, "school", "false")).status).toBe(400);
    expect((await send(app, Buffer.alloc(0), "school", "false")).status).toBe(
      400,
    );
    expect((await request(app).post('/api/receipt-import?kind=bus').set(as('admin')).set('Content-Type', 'application/octet-stream').send(wrong)).status).toBe(400); // prettier-ignore
  });
});
