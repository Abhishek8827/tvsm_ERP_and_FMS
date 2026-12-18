import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../app.js";
import { loadEnv } from "../config/env.js";
import { createLogger } from "../utils/logger.js";
import { makeFakeAdvanceStore } from "../services/fakeAdvanceStore.js";

const T = "tvsm";
const env = loadEnv({
  MONGODB_URI: "mongodb://unused",
  NODE_ENV: "test",
  DEFAULT_TENANT_ID: T,
});
const mk = (id, role) => ({ _id: id, firebaseUid: id, email: `${id}@x.com`, name: id, role, tenantId: T, isActive: true }); // prettier-ignore
const users = { admin: mk('admin', 'admin'), principal: mk('principal', 'principal'), cashier: mk('cashier', 'cashier') }; // prettier-ignore
const as = (t) => ({ Authorization: `Bearer ${t}` });

const students = [
  { _id: "s1", admissionNo: "1", name: "A", classKey: "5", status: "active" },
  { _id: "s2", admissionNo: "2", name: "B", classKey: "5", status: "inactive" },
  { _id: "s3", admissionNo: "3", name: "C", classKey: "5", status: "active" },
  { _id: "s4", admissionNo: "4", name: "D", classKey: "5", status: "active" },
];
// s1 owes 5000 (old) + 12000 (June) school, nothing paid; s2 owes bus old 8000; s3 paid in full.
const charges = [
  {
    studentId: "s1",
    head: "old_fees",
    period: "opening",
    dueDate: "2026-04-01",
    amountPaise: 500000,
  },
  {
    studentId: "s1",
    head: "tuition",
    period: "2026-06",
    dueDate: "2026-06-10",
    amountPaise: 120000,
  },
  {
    studentId: "s2",
    head: "transport_old",
    period: "opening",
    dueDate: "2026-04-01",
    amountPaise: 800000,
  },
  {
    studentId: "s3",
    head: "tuition",
    period: "2026-06",
    dueDate: "2026-06-10",
    amountPaise: 100000,
  },
  // s4: March was paid 1000, then the fee was cut to 800: Rs 200 is an advance nobody can use this year
  {
    studentId: "s4",
    head: "tuition",
    period: "2027-03",
    dueDate: "2027-03-10",
    amountPaise: 80000,
    revisionPaise: -20000,
  },
].map((c, i) => ({ _id: `c${i}`, ...c }));
const receipts = [
  { studentId: 's4', kind: 'school', status: 'valid', lines: [{ head: 'tuition', period: '2027-03', chargeId: 'c4', amountPaise: 100000 }] }, // prettier-ignore
  { studentId: 's3', kind: 'school', status: 'valid', lines: [{ head: 'tuition', period: '2026-06', chargeId: 'c3', amountPaise: 100000 }] }, // prettier-ignore
];

let app;
let state;
function build(over = {}) {
  state = {
    closed: new Set(),
    posted: [],
    audit: [],
    backupAt: new Date(),
    pins: { ok: "1234" },
    ...over,
  };
  const sessionStore = {
    ensure: async (_t, fy) => ({
      fy,
      status: state.closed.has(fy) ? "closed" : "open",
    }),
    list: async () => [...new Set(['2026-27', ...state.closed])].map((fy) => ({ fy, status: state.closed.has(fy) ? 'closed' : 'open', summary: state.summary })), // prettier-ignore
    openFys: async () => ["2026-27"].filter((f) => !state.closed.has(f)),
    pendingCounts: async () => ({ pendingCancellations: state.cancels ?? 0, pendingVouchers: state.vouchers ?? 0 }), // prettier-ignore
    isClosed: async (_t, fy) =>
      state.closed.has(fy) || state.closingFys?.has(fy) === true,
    beginClose: async ({ fy }) => {
      if (state.closed.has(fy)) return { state: "closed" };
      if (state.busy) return { state: "busy" };
      const resumed = state.closingFys?.has(fy) === true;
      (state.closingFys ??= new Set()).add(fy);
      state.stages = [];
      return { state: "started", closeId: "close-1", resumed };
    },
    setStage: async ({ stage }) => state.stages.push(stage),
    markClosed: async ({ fy, summary }) => {
      if (state.closed.has(fy)) return null;
      state.closed.add(fy);
      state.summary = summary;
      return { fy, status: "closed", summary };
    },
  };
  state.sessionStoreRef = sessionStore;
  app = createApp(env, createLogger("silent"), {
    verifyToken: async (t) => ({ uid: t, role: t, tenantId: T }),
    userStore: {
      findByFirebaseUid: async (_t, uid) => users[uid],
      touchLogin: async () => {},
    },
    auditStore: {
      append: async (e) => state.audit.push(e),
      list: async () => ({
        rows: state.backupAt ? [{ at: state.backupAt }] : [],
        total: 1,
      }),
    },
    sessionStore,
    settingsLockStore: {
      verify: async ({ pin }) => (state.noPin ? { notSet: true } : pin === state.pins.ok ? { ok: true } : { wrong: true, triesLeft: 4 }), // prettier-ignore
    },
    feeStore: {
      get: async (_t, fy) =>
        fy === "2027-28" && !state.noStructure ? { fy } : null,
    },
    studentStore: { forFees: async () => students },
    advanceStore: (state.advanceStore = makeFakeAdvanceStore()),
    chargeStore: {
      listForStudents: async (_t, ids) =>
        charges.filter((c) => ids.includes(c.studentId)),
      carryConflicts: async () => state.conflicts ?? 0,
      postCarry: async (_t, fy, items) => {
        if (state.failCarry) throw new Error("database went away");
        // add-only, like the real one; returns how many carried charges now exist
        for (const i of items) {
          const have = state.posted.some(
            (p) =>
              p.fy === fy &&
              p.studentId === i.studentId &&
              p.head === i.head &&
              p.period === i.period,
          );
          if (!have) state.posted.push({ fy, ...i });
        }
        return (
          state.posted.filter((p) => p.fy === fy).length - (state.shortBy ?? 0)
        );
      },
    },
    receiptStore: { linesForStudents: async (_t, ids) => receipts.filter((r) => ids.includes(r.studentId)) }, // prettier-ignore
    rebateStore: { activeForStudents: async () => [] },
    cashbookStore: {
      getSettings: async () => ({
        transportStartDate: "2026-04-01",
        transportOpeningPaise: 0,
      }),
      gather: async () => ({
        receipts: [],
        ledgerDay: [],
        opening: { cash: 150000, petty: 20000, "bank:b1": 700000 },
        payments: [],
        transportBefore: 90000,
        transportHeadName: "TRANSPORT SERVICES",
        cancelledToday: 0,
      }),
    },
    moneyStore: { listBanks: async () => [{ _id: "b1", name: "IDFC" }] },
  });
}
const close = (who = 'admin', body = {}) =>
  request(app).post('/api/session/close').set(as(who)).send({ fy: '2026-27', confirmText: '2026-27', pin: '1234', ...body }); // prettier-ignore

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-03-31T10:00:00+05:30"));
  build();
});
afterEach(() => vi.useRealTimers());

describe("Session", () => {
  it("Admin and Principal can look, the Cashier cannot, nobody can close but the Admin", async () => {
    expect(
      (await request(app).get("/api/session").set(as("admin"))).status,
    ).toBe(200);
    expect(
      (await request(app).get("/api/session").set(as("principal"))).status,
    ).toBe(200);
    expect(
      (await request(app).get("/api/session").set(as("cashier"))).status,
    ).toBe(403);
    expect((await close("principal")).status).toBe(403);
    expect((await close("cashier")).status).toBe(403);
    expect(
      (await request(app).post("/api/session/close").send({})).status,
    ).toBe(401);
  });

  it("preview shows the checklist and exactly what will carry", async () => {
    const r = await request(app)
      .get("/api/session/preview?fy=2026-27")
      .set(as("principal"));
    expect(r.status).toBe(200);
    expect(r.body.ready).toBe(true);
    expect(r.body.carry).toMatchObject({
      students: 2,
      schoolCarryPaise: 620000, // s1: old 5000 + June 1200 (nothing paid)
      transportCarryPaise: 800000, // s2: old bus 8000
      carryCharges: 2, // one school Old Fee for s1, one bus Old Fee for s2
    });
  });

  it("the close is blocked before 31 March, without a fresh backup, with pending work or no new fee structure", async () => {
    vi.setSystemTime(new Date("2027-03-30T10:00:00+05:30"));
    expect((await close()).body.error.code).toBe("CLOSE_NOT_READY");
    vi.setSystemTime(new Date("2027-03-31T10:00:00+05:30"));
    for (const over of [
      { backupAt: null },
      { cancels: 1 },
      { vouchers: 2 },
      { noStructure: true },
    ]) {
      build(over);
      const r = await close();
      expect(r.status, JSON.stringify(over)).toBe(409);
      expect(r.body.error.code).toBe("CLOSE_NOT_READY");
      expect(state.posted).toEqual([]); // nothing was written
      expect(state.closed.size).toBe(0);
    }
  });

  it("needs the typed year and the right PIN (and a PIN to exist)", async () => {
    expect((await close("admin", { confirmText: "2026" })).status).toBe(422);
    expect((await close("admin", { pin: "9999" })).status).toBe(403);
    build({ noPin: true });
    expect((await close()).body.error.code).toBe("PIN_NOT_SET");
    expect(state.posted).toEqual([]);
  });

  it("unused advance is carried as advance, not as dues, and shown in the preview", async () => {
    const r = await request(app)
      .get("/api/session/preview?fy=2026-27")
      .set(as("principal"));
    expect(r.body.carry).toMatchObject({
      advancePaise: 20000,
      advanceStudents: 1,
      students: 2, // s4 owes nothing, so it is not counted as carrying dues
    });
  });

  it("closing writes the advance for the next year once, and a retry adds nothing", async () => {
    const r = await close();
    expect(r.status).toBe(200);
    expect(r.body.summary).toMatchObject({
      advanceCarryPaise: 20000,
      advanceStudents: 1,
    });
    expect(state.advanceStore.all()).toEqual([
      expect.objectContaining({
        studentId: "s4",
        fy: "2027-28",
        fromFy: "2026-27",
        head: "tuition",
        amountPaise: 20000,
      }),
    ]);
    // nothing carried as dues for s4
    expect(state.posted.some((p) => p.studentId === "s4")).toBe(false);
    await close();
    expect(state.advanceStore.all()).toHaveLength(1);
  });

  it("closes: old fees go to the NEXT year, the year is locked, the snapshot and audit are kept", async () => {
    const r = await close();
    expect(r.status).toBe(200);
    expect(state.posted.every((p) => p.fy === '2027-28' && p.period === 'opening' && p.dueDate === '2027-04-01')).toBe(true); // prettier-ignore
    expect(
      state.posted
        .map((p) => `${p.studentId}:${p.head}:${p.amountPaise}`)
        .sort(),
    ).toEqual(["s1:old_fees:620000", "s2:transport_old:800000"]);
    expect(r.body.summary.balances).toMatchObject({
      cashPaise: 150000,
      pettyPaise: 20000,
      transportPaise: 90000,
      banks: [{ bankId: "b1", name: "IDFC", paise: 700000 }],
    });
    expect(state.audit.at(-1)).toMatchObject({
      entity: "session_close",
      entityId: "2026-27",
    });
    // the same close again (double click / retry) is refused and writes nothing new
    const before = state.posted.length;
    const again = await close();
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe("SESSION_CLOSED");
    expect(state.posted.length).toBe(before);
  });
});

describe("Session close: safe to retry, one operation, audited", () => {
  it("is blocked when a hand-entered Old Fee already sits in the next year (it would be skipped silently)", async () => {
    build({ conflicts: 2 });
    const r = await close();
    expect(r.body.error.code).toBe("CLOSE_NOT_READY");
    expect(r.body.error.fields.checks).toContain("conflicts");
    expect(state.posted).toEqual([]);
  });

  it("progress is audited under ONE closeId: started, carried, closed", async () => {
    expect((await close()).status).toBe(200);
    const mine = state.audit.filter((a) => a.entity === "session_close");
    expect(mine.map((a) => a.newValue.stage)).toEqual([
      "started",
      "carried",
      "closed",
    ]);
    expect(new Set(mine.map((a) => a.newValue.closeId))).toEqual(
      new Set(["close-1"]),
    );
    expect(state.stages).toEqual(["carried"]);
  });

  it("a failure half way: the year is NOT marked closed, stays frozen, failure is audited", async () => {
    build({ failCarry: true });
    const r = await close();
    expect(r.status).toBe(500);
    expect(state.closed.size).toBe(0);
    expect(state.stages).toEqual(["failed"]);
    expect(state.audit.filter((a) => a.entity === 'session_close').map((a) => a.newValue.stage)).toEqual(['started', 'failed']); // prettier-ignore
    // the year takes no more money writes until the close finishes
    expect(await state.sessionStoreRef.isClosed("tvsm", "2026-27")).toBe(true);
  });

  it("running it again after a failure RESUMES the same operation and creates no duplicate", async () => {
    build({ failCarry: true });
    expect((await close()).status).toBe(500);
    state.failCarry = false;
    const r = await close();
    expect(r.status).toBe(200);
    const resumed = state.audit
      .filter((a) => a.newValue?.stage === "started")
      .at(-1);
    expect(resumed.newValue.resumed).toBe(true);
    expect(state.posted).toHaveLength(2); // one school + one bus Old Fee, once
    expect(state.closed.has("2026-27")).toBe(true);
  });

  it("a second close while one is running is refused (CLOSE_IN_PROGRESS) and writes nothing", async () => {
    build({ busy: true });
    const r = await close();
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe("CLOSE_IN_PROGRESS");
    expect(state.posted).toEqual([]);
  });

  it("refuses to mark the year closed when a carried fee is missing (never closes on a short carry)", async () => {
    state.shortBy = 1;
    const r = await close();
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe("CARRY_MISMATCH");
    expect(state.closed.size).toBe(0);
  });
});
