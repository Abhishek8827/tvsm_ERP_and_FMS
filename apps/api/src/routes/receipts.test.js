import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildCharges, isSameIstDay, receiptNumber } from "@erp/shared";
import { AppError } from "../utils/errors.js";
import { createApp } from "../app.js";
import { loadEnv } from "../config/env.js";
import { createLogger } from "../utils/logger.js";
import { makeFakeAdvanceStore } from "../services/fakeAdvanceStore.js";

const TENANT = "tvsm";
const env = loadEnv({
  MONGODB_URI: "mongodb://unused",
  NODE_ENV: "test",
  DEFAULT_TENANT_ID: TENANT,
});
const users = Object.fromEntries(
  ["admin", "principal", "cashier", "accountant", "teacher"].map((r) => [
    r,
    {
      _id: r,
      firebaseUid: r,
      email: `${r}@x.com`,
      name: r,
      role: r,
      tenantId: TENANT,
      isActive: true,
    },
  ]),
);
const S1 = "a".repeat(23) + "1";
const S2 = "a".repeat(23) + "2";
const rs = (n) => n * 100;

function build({
  withOld = false,
  chart = null,
  postedUntil = null,
  customFees = [],
  olderDuePaise = 0, // unpaid in 2025-26, a year that is not closed
  advances = [], // advance carried from the closed year: [{ studentId, fy, fromFy, head, amountPaise }]
} = {}) {
  const audit = [];
  const receipts = [];
  const cancellations = [];
  const notes = [];
  const counters = {};
  const students = {
    [S1]: {
      _id: S1,
      name: "Aarav",
      admissionNo: "10",
      classKey: "1",
      status: "active",
      contactNo: "9876543210",
    },
    [S2]: {
      _id: S2,
      name: "Left",
      admissionNo: "11",
      classKey: "1",
      status: "inactive",
    },
  };
  const charges = [
    ...buildCharges({
      fy: "2026-27",
      classFee: { tuition: rs(1000), admission: 0, form: 0 },
      transportMonthly: rs(500),
      customFees,
    }),
    ...(withOld
      ? [
          {
            head: "old_fees",
            period: "opening",
            dueDate: "2026-04-01",
            amount: rs(2000),
          },
        ]
      : []),
  ]
    .filter((c) => !postedUntil || c.dueDate <= postedUntil)
    .map((c, i) => ({ ...c, _id: `c${i}`, amountPaise: c.amount }));
  const auth = {
    verifyToken: async (t) => ({ uid: t, role: t, tenantId: TENANT }),
    sessionStore: { isClosed: async () => false, list: async () => [] }, // guard + B9
    userStore: {
      findByFirebaseUid: async (_t, uid) => users[uid],
      touchLogin: async () => {},
    },
    auditStore: { append: async (e) => audit.push(e) },
    studentStore: { findById: async (_t, id) => students[id] ?? null },
    feeStore: { get: async () => chart },
    advanceStore: makeFakeAdvanceStore(advances),
    chargeStore: {
      listForStudent: async (_t, _id, fy) =>
        fy === "2025-26"
          ? [
              {
                _id: "old1",
                head: "tuition",
                period: "2026-03",
                dueDate: "2026-03-15",
                amountPaise: olderDuePaise,
              },
            ]
          : charges,
      yearsForStudent: async () =>
        olderDuePaise ? ["2025-26", "2026-27"] : ["2026-27"],
    },
    // Only the bank lookup is needed here: the bank "b1" is active, anything else is unknown.
    moneyStore: {
      findActiveBank: async (_t, id) =>
        id === BANK ? { _id: BANK, name: "IDFC" } : null,
    },
    // Same behaviour as the real store: same key = same receipt, numbers per kind, rules re-checked.
    receiptStore: {
      // Same as the real store: read-only preview of the next number, never uses one up.
      nextNumber: async (_t, kind, fy) =>
        receiptNumber(kind, fy, (counters[`${kind}:${fy}`] ?? 0) + 1),
      issue: async ({
        studentId,
        fy,
        kind,
        idempotencyKey,
        build: make,
        audit: log,
      }) => {
        const again = receipts.find((r) => r.idempotencyKey === idempotencyKey);
        if (again) return { receipt: again, replay: true };
        const doc = await make(
          receipts.filter((r) => String(r.studentId) === String(studentId)),
        );
        const k = `${kind}:${fy}`;
        counters[k] = (counters[k] ?? 0) + 1;
        const saved = {
          ...doc,
          _id: `${"c".repeat(23)}${receipts.length + 1}`,
          kind,
          fy,
          studentId,
          idempotencyKey,
          seq: counters[k],
          number: receiptNumber(kind, fy, counters[k]),
          issuedAt: new Date(),
        };
        if (log) await log(saved);
        receipts.push(saved);
        return { receipt: saved, replay: false };
      },
      findById: async (_t, id) => {
        const r = receipts.find((x) => x._id === id);
        if (!r) return null;
        // Same as the real store: a cancelled receipt carries its `cancellation`.
        const live = cancellations.find(
          (c) => c.receiptId === id && c.status === "cancelled",
        );
        return { ...r, cancellation: live ?? null };
      },
      list: async ({ kind, page, pageSize }) => {
        const rows = receipts
          .filter((r) => !kind || r.kind === kind)
          .map((r) => ({
            ...r,
            status: cancellations.some(
              (c) => c.receiptId === r._id && c.status === "cancelled",
            )
              ? "cancelled"
              : "valid",
          }));
        const groups = {};
        for (const r of rows.filter((x) => x.status === "valid")) {
          const k = `${r.kind}|${r.mode}`;
          groups[k] = groups[k] ?? {
            kind: r.kind,
            mode: r.mode,
            paise: 0,
            count: 0,
          };
          groups[k].paise += r.totalPaise;
          groups[k].count += 1;
        }
        return {
          rows: rows.slice((page - 1) * pageSize, page * pageSize),
          total: rows.length,
          groups: Object.values(groups),
        };
      },
      listAll: async () => receipts.map((r) => ({ ...r, status: "valid" })),
      cancelDirect: async ({ receipt, reason, user, audit: log }) => {
        // Same rule as the real store: only on the IST day the receipt was issued.
        if (!isSameIstDay(receipt.issuedAt, new Date()))
          throw new AppError(
            "CANCEL_ONLY_SAME_DAY",
            409,
            "A receipt can be cancelled only on the day it was issued.",
          );
        const live = cancellations.find(
          (c) => c.receiptId === String(receipt._id),
        );
        if (live?.status === "cancelled") return null;
        const c = live ?? {
          _id: `q${cancellations.length + 1}`,
          receiptId: String(receipt._id),
          reason,
        };
        Object.assign(c, { status: "cancelled", decidedByName: user.name });
        if (log) await log(c);
        if (!live) cancellations.push(c);
        return c;
      },
      // Same as the real store: notes sit beside the receipt, the receipt is never edited.
      listNotes: async (_t, id) => notes.filter((n) => n.receiptId === id),
      addNote: async ({ receipt, note, user, audit: log }) => {
        const n = {
          _id: `n${notes.length + 1}`,
          receiptId: String(receipt._id),
          note,
          createdByName: user.name,
          createdAt: new Date(),
        };
        if (log) await log(n);
        notes.push(n);
        return n;
      },
      listForStudent: async (_t, id) =>
        receipts.filter((r) => String(r.studentId) === id),
    },
  };
  return {
    app: createApp(env, createLogger("silent"), auth),
    audit,
    receipts,
    cancellations,
    notes,
    charges,
  };
}
const as = (t) => ({ Authorization: `Bearer ${t}` });
let n = 0;
const key = () => `key-${Date.now()}-${(n += 1)}`;
const BANK = "b".repeat(24);
const collect = (app, body, who = "cashier", idem = key()) =>
  request(app)
    .post("/api/receipts")
    .set(as(who))
    .set("Idempotency-Key", idem)
    .send({ studentId: S1, kind: "school", mode: "cash", ...body });

describe("collecting fees", () => {
  beforeEach(() => {
    // Only the clock is faked: 10 June 2026, 10:30 IST (June fee due, nothing overdue yet).
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-06-09T05:00:00Z"));
  });
  afterEach(() => vi.useRealTimers());

  it("Cashier and Admin can collect; Principal gets 403, no token gets 401", async () => {
    const { app, receipts } = build();
    expect(
      (await collect(app, { input: { newPaise: rs(1000) } }, "principal"))
        .status,
    ).toBe(403);
    expect((await request(app).post("/api/receipts").send({})).status).toBe(
      401,
    );
    const a = await collect(app, { input: { newPaise: rs(1000) } }, "admin");
    expect(a.status).toBe(201);
    expect(receipts).toHaveLength(1);
  });

  it("B9: nothing is collected while an older year with dues is not closed", async () => {
    const { app, receipts } = build({ olderDuePaise: rs(3600) });
    const r = await collect(app, { input: { newPaise: rs(1000) } });
    expect(r.status).toBe(409);
    expect(JSON.stringify(r.body)).toContain("OLD_YEAR_OPEN");
    expect(receipts).toHaveLength(0);
    const d = await request(app)
      .get(`/api/students/${S1}/dues?kind=transport`)
      .set(as("cashier"));
    expect(d.body.olderDues).toEqual([{ fy: "2025-26", duePaise: rs(3600) }]);
  });

  it("needs an Idempotency-Key header", async () => {
    const { app } = build();
    const r = await request(app)
      .post("/api/receipts")
      .set(as("cashier"))
      .send({
        studentId: S1,
        kind: "school",
        mode: "cash",
        input: { newPaise: rs(1000) },
      });
    expect(r.status).toBe(400);
  });

  it("issues a receipt with the S- number, month, audit entry; the same key again is a harmless replay", async () => {
    const { app, audit, receipts } = build();
    const k = key();
    const a = await collect(
      app,
      { input: { newPaise: rs(1000) } },
      "cashier",
      k,
    );
    expect(a.status).toBe(201);
    expect(a.body).toMatchObject({
      number: "2026-27/S-0001",
      totalPaise: rs(1000),
      monthLabel: "June",
      kind: "school",
      student: { admissionNo: "10", name: "Aarav" },
    });
    const again = await collect(
      app,
      { input: { newPaise: rs(1000) } },
      "cashier",
      k,
    );
    expect(again.status).toBe(200);
    expect(again.body.number).toBe("2026-27/S-0001");
    expect(receipts).toHaveLength(1);
    expect(
      audit.filter((e) => e.entity === "receipt" && e.action === "create"),
    ).toHaveLength(1);
  });

  it("school and transport have separate numbers", async () => {
    const { app } = build();
    await collect(app, { input: { newPaise: rs(1000) } });
    const bus = await collect(app, {
      kind: "transport",
      input: { newPaise: rs(500) },
    });
    expect(bus.body.number).toBe("2026-27/T-0001");
    const next = await collect(app, { input: { newPaise: rs(1000) } });
    expect(next.body.number).toBe("2026-27/S-0002");
  });

  it("a bus receipt cannot carry school-only heads", async () => {
    const { app } = build();
    const r = await collect(app, {
      kind: "transport",
      input: { tcPaise: rs(50) },
    });
    expect(r.status).toBe(422);
    expect(r.body.error.code).toBe("BAD_HEAD");
  });

  it("UPI / QR needs a reference; cash keeps none", async () => {
    const { app } = build();
    const no = await collect(app, {
      mode: "upi",
      input: { newPaise: rs(1000) },
    });
    expect(no.status).toBe(422);
    expect(no.body.error.code).toBe("REFERENCE_REQUIRED");
    const yes = await collect(app, {
      mode: "upi",
      reference: "UPI123456",
      bankId: BANK,
      input: { newPaise: rs(1000) },
    });
    expect(yes.body).toMatchObject({
      mode: "upi",
      reference: "UPI123456",
      bankName: "IDFC",
    });
    const cash = await collect(app, {
      mode: "cash",
      reference: "ignored",
      input: { newPaise: rs(1000) },
    });
    expect(cash.body.reference).toBeNull();
  });

  it('the old separate "qr" mode no longer exists: UPI and QR are one mode', async () => {
    const { app } = build();
    const r = await collect(app, {
      mode: "qr",
      reference: "UPI123456",
      bankId: BANK,
      input: { newPaise: rs(1000) },
    });
    expect(r.status).toBe(400);
  });

  it("UPI / QR must name an active bank account; cash has none", async () => {
    const { app, receipts } = build();
    const none = await collect(app, {
      mode: "upi",
      reference: "UPI123456",
      input: { newPaise: rs(1000) },
    });
    expect(none.status).toBe(422);
    expect(none.body.error.code).toBe("BANK_REQUIRED");
    const wrong = await collect(app, {
      mode: "upi",
      reference: "UPI123456",
      bankId: "c".repeat(24),
      input: { newPaise: rs(1000) },
    });
    expect(wrong.body.error.code).toBe("BANK_REQUIRED");
    expect(receipts).toHaveLength(0);
    const cash = await collect(app, {
      mode: "cash",
      input: { newPaise: rs(1000) },
    });
    expect(cash.status).toBe(201);
    expect(cash.body.bankName).toBeNull();
  });

  it("refuses new fees while old fees are pending, and a refused payment uses up no number", async () => {
    const { app, receipts } = build({ withOld: true });
    const bad = await collect(app, { input: { newPaise: rs(1000) } });
    expect(bad.status).toBe(422);
    expect(bad.body.error.code).toBe("OLD_FEES_PENDING");
    expect(receipts).toHaveLength(0);
    const ok = await collect(app, {
      input: { oldPaise: rs(2000), newPaise: rs(1000) },
    });
    expect(ok.status).toBe(201);
    expect(ok.body.number).toBe("2026-27/S-0001");
  });

  it("a late payment adds no late fee, whatever the date", async () => {
    vi.setSystemTime(new Date("2026-06-30T05:00:00Z")); // 15 days after the due date
    const { app, audit } = build();
    const ok = await collect(app, { input: { newPaise: rs(1000) } });
    expect(ok.status).toBe(201);
    expect(ok.body.totalPaise).toBe(rs(1000));
    expect(ok.body.lines.map((l) => l.head)).not.toContain("late");
    expect(audit.find((e) => e.entity === "late_fee")).toBeUndefined();
  });

  it("refuses an inactive student and unknown input", async () => {
    const { app } = build();
    expect(
      (await collect(app, { studentId: S2, input: { newPaise: rs(1000) } }))
        .status,
    ).toBe(409);
    expect((await collect(app, { input: { newPaise: 1.5 } })).status).toBe(400);
  });

  it("dues: every role can look, amounts come from the server", async () => {
    const { app } = build();
    for (const who of ["admin", "principal", "cashier"]) {
      const r = await request(app)
        .get(`/api/students/${S1}/dues?kind=school`)
        .set(as(who));
      expect(r.status).toBe(200);
      expect(r.body.remaining.tuition).toBe(rs(10000));
      expect(r.body.dueNowPaise).toBe(0); // June is due only from the 10th
    }
    expect(
      (
        await request(app)
          .get(`/api/students/${S1}/dues?kind=oops`)
          .set(as("cashier"))
      ).status,
    ).toBe(400);
  });

  it("dues lists the months that are not posted yet, so the whole session can be seen and collected", async () => {
    const chart = {
      fy: "2026-27",
      classFees: [
        { classKey: "1", monthlyTuitionPaise: rs(1000), admissionPaise: 0 },
      ],
      villages: [],
      formFeePaise: 0,
    };
    const { app, charges } = build({ chart, postedUntil: "2026-08-31" });
    const postedBefore = charges.length;
    const res = await request(app)
      .get(`/api/students/${S1}/dues?kind=school`)
      .set(as("cashier"));
    expect(res.status).toBe(200);
    expect(res.body.instalments).toHaveLength(3); // Jun, Jul, Aug are posted
    expect(res.body.upcoming.map((u) => u.period)).toEqual([
      '2026-09', '2026-10', '2026-11', '2026-12', '2027-01', '2027-02', '2027-03',
    ]); // prettier-ignore
    expect(res.body.upcoming.every((u) => u.amountPaise === rs(1000))).toBe(
      true,
    );
    expect(charges).toHaveLength(postedBefore); // reading the dues posts nothing
  });

  it("dues tells the day each month was last paid (IST), so the cashier sees the payment date", async () => {
    const { app } = build();
    const before = await request(app)
      .get(`/api/students/${S1}/dues?kind=school`)
      .set(as("cashier"));
    expect(before.body.paidOn).toEqual({});
    await collect(app, { input: { newPaise: rs(1000) } }, "cashier", key());
    const after = await request(app)
      .get(`/api/students/${S1}/dues?kind=school`)
      .set(as("cashier"));
    expect(after.body.paidOn["2026-06"]).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(Object.keys(after.body.paidOn)).toEqual(["2026-06"]); // only the month that was paid
  });

  it("dues shows the next receipt number, and it matches the receipt that is then made", async () => {
    const { app } = build();
    const dues = () =>
      request(app)
        .get(`/api/students/${S1}/dues?kind=school`)
        .set(as("cashier"));
    const before = (await dues()).body.nextReceiptNumber;
    expect(before).toBe("2026-27/S-0001");
    expect((await dues()).body.nextReceiptNumber).toBe(before); // looking never uses a number up
    const made = await collect(app, {
      input: { oldPaise: 0, newPaise: rs(1000) },
    });
    expect(made.body.number).toBe(before);
    expect((await dues()).body.nextReceiptNumber).toBe("2026-27/S-0002");
    const bus = await request(app)
      .get(`/api/students/${S1}/dues?kind=transport`)
      .set(as("cashier"));
    expect(bus.body.nextReceiptNumber).toBe("2026-27/T-0001");
  });

  it("a receipt can be read by all roles; reprint is audited and marked duplicate (not for Principal)", async () => {
    const { app, audit } = build();
    const made = await collect(app, { input: { newPaise: rs(1000) } });
    const id = made.body.id;
    expect(
      (await request(app).get(`/api/receipts/${id}`).set(as("principal")))
        .status,
    ).toBe(200);
    expect(
      (
        await request(app)
          .get(`/api/receipts/${"b".repeat(24)}`)
          .set(as("cashier"))
      ).status,
    ).toBe(404);
    expect(
      (
        await request(app)
          .post(`/api/receipts/${id}/reprint`)
          .set(as("principal"))
      ).status,
    ).toBe(403);
    const dup = await request(app)
      .post(`/api/receipts/${id}/reprint`)
      .set(as("cashier"));
    expect(dup.status).toBe(200);
    expect(dup.body).toMatchObject({
      duplicate: true,
      number: "2026-27/S-0001",
    });
    expect(audit.some((e) => e.action === "reprint" && e.entityId === id)).toBe(
      true,
    );
  });

  it("the list shows all receipts with totals by type and mode, to every role", async () => {
    const { app } = build();
    await collect(app, { input: { newPaise: rs(1000) } });
    await collect(app, {
      mode: "upi",
      reference: "UPI123456",
      bankId: BANK,
      input: { newPaise: rs(1000) },
    });
    await collect(app, { kind: "transport", input: { newPaise: rs(500) } });
    for (const who of ["admin", "principal", "cashier"]) {
      const r = await request(app).get("/api/receipts").set(as(who));
      expect(r.status).toBe(200);
      expect(r.body.total).toBe(3);
      expect(
        r.body.rows.every(
          (x) => typeof x.studentId === "string" && x.studentId,
        ),
      ).toBe(true);
      expect(r.body.totals).toMatchObject({
        paise: rs(2500),
        count: 3,
        byKind: { school: rs(2000), transport: rs(500) },
        byMode: { cash: rs(1500), upi: rs(1000) },
      });
    }
    expect(
      (await request(app).get("/api/receipts?from=oops").set(as("cashier")))
        .status,
    ).toBe(400);
  });

  it("Admin, Cashier and Accountant cancel a receipt directly (reason needed, once); Principal and Teacher cannot", async () => {
    const { app, audit } = build();
    const cancel = (id, who, reason = "Wrong student") =>
      request(app)
        .post(`/api/receipts/${id}/cancel`)
        .set(as(who))
        .send({ reason });
    const fresh = async () =>
      (await collect(app, { input: { newPaise: rs(1000) } })).body.id;
    const first = await fresh();
    expect((await cancel(first, "principal")).status).toBe(403);
    expect((await cancel(first, "teacher")).status).toBe(403);
    expect((await cancel(first, "cashier", "x")).status).toBe(400);
    // the old request route is gone
    expect(
      (
        await request(app)
          .post(`/api/receipts/${first}/cancel-request`)
          .set(as("cashier"))
          .send({ reason: "Wrong student" })
      ).status,
    ).toBe(404);
    for (const who of ["cashier", "accountant", "admin"]) {
      const id = who === "cashier" ? first : await fresh();
      expect((await cancel(id, who)).status, who).toBe(200);
      expect(
        (await request(app).get(`/api/receipts/${id}`).set(as("principal")))
          .body.status,
      ).toBe("cancelled");
      expect((await cancel(id, who, "again")).status).toBe(409);
    }
    expect(
      audit.some(
        (e) =>
          e.action === "cancel" &&
          e.entity === "receipt" &&
          e.reason === "Wrong student",
      ),
    ).toBe(true);
  });

  it("a receipt of an earlier day cannot be cancelled by anyone, not even the Admin", async () => {
    const { app, receipts } = build();
    const id = (await collect(app, { input: { newPaise: rs(1000) } })).body.id;
    receipts.find((r) => r._id === id).issuedAt = new Date(
      Date.now() - 36 * 3600 * 1000,
    );
    for (const who of ["admin", "cashier", "accountant"]) {
      const r = await request(app)
        .post(`/api/receipts/${id}/cancel`)
        .set(as(who))
        .send({ reason: "Wrong student" });
      expect(r.status, who).toBe(409);
      expect(r.body.error.code).toBe("CANCEL_ONLY_SAME_DAY");
    }
    expect(
      (await request(app).get(`/api/receipts/${id}`).set(as("admin"))).body
        .status,
    ).toBe("valid");
  });

  it("only the Admin adds a correction note, on a receipt of any day; everyone who sees receipts reads it; the receipt stays as it was; the audit log has no text", async () => {
    const { app, audit, receipts } = build();
    const id = (await collect(app, { input: { newPaise: rs(1000) } })).body.id;
    receipts.find((r) => r._id === id).issuedAt = new Date(
      Date.now() - 40 * 24 * 3600 * 1000,
    );
    const before = JSON.stringify(receipts.find((r) => r._id === id));
    const post = (who, note = "Wrong head: tuition, not old fees") =>
      request(app)
        .post(`/api/receipts/${id}/correction-notes`)
        .set(as(who))
        .send({ note });
    for (const who of ["cashier", "accountant", "principal", "teacher"])
      expect((await post(who)).status, who).toBe(403);
    expect((await post("admin", "x")).status).toBe(400);
    expect(
      (
        await request(app)
          .post(`/api/receipts/${"b".repeat(24)}/correction-notes`)
          .set(as("admin"))
          .send({ note: "Some note" })
      ).status,
    ).toBe(404);
    const made = await post("admin");
    expect(made.status).toBe(201);
    expect(made.body.note).toBe("Wrong head: tuition, not old fees");
    for (const who of ["admin", "cashier", "accountant", "principal"]) {
      const got = await request(app)
        .get(`/api/receipts/${id}/correction-notes`)
        .set(as(who));
      expect(got.status, who).toBe(200);
      expect(got.body.rows).toHaveLength(1);
    }
    expect(
      (
        await request(app)
          .get(`/api/receipts/${id}/correction-notes`)
          .set(as("teacher"))
      ).status,
    ).toBe(403);
    expect(JSON.stringify(receipts.find((r) => r._id === id))).toBe(before);
    const entry = audit.find((e) => e.entity === "receipt_note");
    expect(entry.action).toBe("create");
    expect(JSON.stringify(entry)).not.toContain("Wrong head");
  });

  it("only the Admin can export; it is audited", async () => {
    const { app, audit } = build();
    await collect(app, { input: { newPaise: rs(1000) } });
    expect(
      (await request(app).get("/api/receipts/export").set(as("cashier")))
        .status,
    ).toBe(403);
    expect(
      (await request(app).get("/api/receipts/export").set(as("principal")))
        .status,
    ).toBe(403);
    const r = await request(app)
      .get("/api/receipts/export")
      .set(as("admin"))
      .buffer(true);
    expect(r.status).toBe(200);
    expect(r.headers["content-type"]).toMatch(/spreadsheetml/);
    expect(
      audit.some((e) => e.action === "export" && e.entity === "receipts"),
    ).toBe(true);
  });
});

describe("the school's own fee heads on a receipt", () => {
  const chart = {
    classFees: [
      { classKey: "1", monthlyTuitionPaise: rs(1000), admissionPaise: 0 },
    ],
    formFeePaise: 0,
    villages: [],
    customHeads: [
      { key: "x_lab", label: "Lab Fee", receipt: "school", active: true },
      { key: "x_gps", label: "GPS Fee", receipt: "transport", active: true },
    ],
  };
  const customFees = [
    { key: "x_lab", monthlyPaise: rs(200) },
    { key: "x_gps", monthlyPaise: rs(50) },
  ];
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-06-09T05:00:00Z"));
  });
  afterEach(() => vi.useRealTimers());

  it("the dues screen lists the heads of that receipt only, with what is still unpaid", async () => {
    const { app } = build({ chart, customFees });
    const d = await request(app)
      .get(`/api/students/${S1}/dues?kind=school`)
      .set(as("cashier"));
    expect(d.status, JSON.stringify(d.body)).toBe(200);
    expect(d.body.customHeads).toEqual([
      { key: "x_lab", label: "Lab Fee", active: true },
    ]);
    expect(d.body.remaining.x_lab).toBeGreaterThan(0);
    expect(d.body.remaining).not.toHaveProperty("x_gps");
  });
  it("collects tuition and a custom head together; the receipt keeps the head's name", async () => {
    const { app, receipts } = build({ chart, customFees });
    const r = await collect(app, {
      input: { newPaise: rs(1000), extra: { x_lab: rs(200) } },
    });
    expect(r.status).toBe(201);
    expect(r.body.totalPaise).toBe(rs(1200));
    expect(r.body.lines.map((l) => [l.head, l.label, l.amountPaise])).toEqual([
      ["tuition", "Tuition Fees", rs(1000)],
      ["x_lab", "Lab Fee", rs(200)],
    ]);
    expect(receipts).toHaveLength(1);
  });
  it("refuses a head of the other receipt, an unknown head, a bad key and too much", async () => {
    const { app, receipts } = build({ chart, customFees });
    for (const extra of [
      { x_gps: rs(10) },
      { x_nope: rs(10) },
      { lab: rs(10) },
      { x_lab: rs(99999) },
    ])
      expect(
        (await collect(app, { input: { extra } })).status,
      ).toBeGreaterThanOrEqual(400);
    expect(receipts).toHaveLength(0);
  });
  it("a head only the Cashier or Admin can collect, never the Principal", async () => {
    const { app } = build({ chart, customFees });
    expect(
      (await collect(app, { input: { extra: { x_lab: rs(10) } } }, "principal"))
        .status,
    ).toBe(403);
  });
  it("the same key again is a replay: money is never taken twice", async () => {
    const { app, receipts } = build({ chart, customFees });
    const body = { input: { extra: { x_lab: rs(100) } } };
    const a = await collect(app, body, "cashier", "same-key-001");
    const b = await collect(app, body, "cashier", "same-key-001");
    expect([a.status, b.status]).toEqual([201, 200]);
    expect(receipts).toHaveLength(1);
  });
});

describe("a renamed standard head", () => {
  const chart = {
    classFees: [
      { classKey: "1", monthlyTuitionPaise: rs(1000), admissionPaise: 0 },
    ],
    formFeePaise: 0,
    villages: [],
    headSettings: { tuition: { label: "Monthly Fee" } },
  };
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-06-09T05:00:00Z"));
  });
  afterEach(() => vi.useRealTimers());

  it("the dues screen gets the names and what is switched off", async () => {
    const { app } = build({ chart });
    const d = await request(app)
      .get(`/api/students/${S1}/dues?kind=school`)
      .set(as("cashier"));
    expect(d.status).toBe(200);
    expect(d.body.headLabels).toMatchObject({
      tuition: "Monthly Fee",
      transport: "Transport Fees",
    });
    expect(d.body.headsOff).toEqual([]);
  });
  it("a new receipt prints the new name and is marked renamed", async () => {
    const { app } = build({ chart });
    const r = await collect(app, { input: { newPaise: rs(1000) } });
    expect(r.status).toBe(201);
    expect(r.body.lines[0]).toMatchObject({
      head: "tuition",
      label: "Monthly Fee",
      renamed: true,
    });
  });
});

describe("advance carried from the closed year", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-06-09T05:00:00Z"));
  });
  afterEach(() => vi.useRealTimers());
  const adv = (head, paise) => ({
    studentId: S1,
    fy: "2026-27",
    fromFy: "2025-26",
    head,
    amountPaise: paise,
  });
  const dues = (app, kind = "school") =>
    request(app)
      .get(`/api/students/${S1}/dues?kind=${kind}`)
      .set(as("cashier"));

  it("pays the Old Fees first and is shown as adjusted, never as paid", async () => {
    const { app } = build({
      withOld: true,
      advances: [adv("tuition", rs(1500))],
    });
    const r = await dues(app);
    expect(r.status).toBe(200);
    expect(r.body.advanceAdjustedPaise).toBe(rs(1500));
    expect(r.body.advanceUnusedPaise).toBe(0);
    const old = r.body.instalments
      .flatMap((i) => i.items)
      .find((x) => x.head === "old_fees");
    expect(old).toMatchObject({ adjusted: rs(1500), paid: 0, due: rs(500) });
    expect(r.body.remaining.old_fees).toBe(rs(500));
  });

  it("what is left after the Old Fees goes to the oldest tuition", async () => {
    const { app } = build({
      withOld: true,
      advances: [adv("tuition", rs(3000))],
    });
    const r = await dues(app);
    const items = r.body.instalments.flatMap((i) => i.items);
    expect(items.find((x) => x.head === "old_fees").due).toBe(0);
    const june = items.find((x) => x.head === "tuition");
    expect(june).toMatchObject({ adjusted: rs(1000), due: rs(0) });
  });

  it("school advance never pays the bus receipt", async () => {
    const { app } = build({ advances: [adv("tuition", rs(5000))] });
    const r = await dues(app, "transport");
    expect(r.body.advanceAdjustedPaise).toBe(0);
    expect(r.body.advanceUnusedPaise).toBe(0);
  });

  it("the receipt records how much advance covered the fees, apart from the money received", async () => {
    const { app } = build({
      withOld: true,
      advances: [adv("tuition", rs(1500))],
    });
    const ok = await collect(app, { input: { oldPaise: rs(500) } });
    expect(ok.status).toBe(201);
    expect(ok.body.totalPaise).toBe(rs(500)); // only the real money
    expect(ok.body.advanceAdjustedPaise).toBe(rs(1500));
    const plain = build({ withOld: true });
    const p = await collect(plain.app, { input: { oldPaise: rs(500) } });
    expect(p.body.advanceAdjustedPaise).toBe(0);
  });

  it("the cashier can collect only what is still due; more than that is refused", async () => {
    const { app, receipts } = build({
      withOld: true,
      advances: [adv("tuition", rs(1500))],
    });
    const tooMuch = await collect(app, { input: { oldPaise: rs(2000) } });
    expect(tooMuch.status).toBe(422);
    expect(tooMuch.body.error.code).toBe("OVER_PAYMENT");
    expect(receipts).toHaveLength(0);
    const ok = await collect(app, { input: { oldPaise: rs(500) } });
    expect(ok.status).toBe(201);
    expect(ok.body.totalPaise).toBe(rs(500));
    const after = await dues(app);
    expect(after.body.remaining.old_fees).toBe(0);
  });
});
