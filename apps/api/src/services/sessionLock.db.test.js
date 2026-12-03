import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Charge } from "../models/Charge.js";
import { Receipt } from "../models/Receipt.js";
import { SessionYear } from "../models/SessionYear.js";
import { resetSessionLockCache } from "./sessionLock.js";
import { makeSessionStore } from "./sessionStore.js";
import { makeChargeStore, makeReceiptStore } from "./stores.js";

/**
 * The closed-session lock and the close operation on a REAL database (in-memory replica set).
 * Skipped, loudly, where no mongod can be downloaded; the logic is also covered without a
 * database in sessionLock.test.js and routes/session.test.js.
 */
let repl;
try {
  repl = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
} catch (err) {
  if (process.env.CI) throw err; // in CI a missing database must FAIL, never skip quietly
  console.warn(
    "[sessionLock.db.test] no mongod available, DB tests skipped:",
    err.message,
  );
}
const haveDb = repl !== undefined;
const sessions = makeSessionStore();
const charges = makeChargeStore();
const receipts = makeReceiptStore();
const user = { id: "u1", name: "Admin" };
const sid = () => new mongoose.Types.ObjectId();
let T;
let n = 0;

beforeAll(async () => {
  if (!repl) return;
  await mongoose.connect(repl.getUri(), { dbName: "test" });
  await Promise.all([Receipt.init(), Charge.init(), SessionYear.init()]);
}, 120_000);
afterAll(async () => {
  if (!repl) return;
  await mongoose.disconnect();
  await repl.stop();
});
beforeEach(() => {
  T = `t${(n += 1)}`; // every test is its own school
  resetSessionLockCache();
});

const close = async (fy) => {
  await sessions.ensure(T, fy);
  const b = await sessions.beginClose({ tenantId: T, fy, user });
  await sessions.markClosed({
    tenantId: T,
    fy,
    user,
    summary: {},
    closeId: b.closeId,
  });
  resetSessionLockCache();
};
const doc = () => ({
  lines: [{ head: "tuition", amountPaise: 100000 }],
  totalPaise: 100000,
  dueAfterPaise: 0,
  mode: "cash",
  cashierId: "c1",
  student: { admissionNo: "1", name: "A" },
});
const issue = (fy, key) =>
  receipts.issue({ tenantId: T, studentId: sid(), fy, kind: 'school', idempotencyKey: key, build: async () => doc() }); // prettier-ignore

describe.skipIf(!haveDb)("closed session on a real database", () => {
  it("a receipt cannot be issued into a closed year, and no number is used up", async () => {
    await close("2026-27");
    await expect(issue("2026-27", "k1")).rejects.toMatchObject({
      code: "SESSION_CLOSED",
    });
    expect(await Receipt.countDocuments({ tenantId: T })).toBe(0);
    const ok = await issue("2027-28", "k2");
    expect(ok.receipt.seq).toBe(1);
  });

  it("a receipt of a year that was open is read-only once the year closes (edit and delete refused)", async () => {
    const r = (await issue("2026-27", "k3")).receipt;
    await close("2026-27");
    // Receipts are insert-only anyway (the immutable rule fires first); the closed-year hook is the second lock.
    await expect(Receipt.updateOne({ tenantId: T, _id: r._id }, { $set: { totalPaise: 1 } })).rejects.toThrow(/immutable|closed/i); // prettier-ignore
    await expect(Receipt.deleteOne({ tenantId: T, _id: r._id })).rejects.toThrow(/immutable|closed/i); // prettier-ignore
    expect(
      (await Receipt.findOne({ tenantId: T, _id: r._id }).lean()).totalPaise,
    ).toBe(100000);
  });

  it("a charge that can normally be edited is refused with SESSION_CLOSED once its year is closed", async () => {
    const item = { studentId: sid(), head: 'tuition', period: '2026-06', dueDate: '2026-06-10', amountPaise: 100 }; // prettier-ignore
    await charges.postBatch(T, "2026-27", [item]);
    const row = await Charge.findOne({ tenantId: T }).lean();
    await close("2026-27");
    await expect(Charge.updateOne({ tenantId: T, _id: row._id }, { $set: { amountPaise: 1 } })).rejects.toMatchObject({ code: 'SESSION_CLOSED' }); // prettier-ignore
    await expect(Charge.deleteOne({ tenantId: T, _id: row._id })).rejects.toMatchObject({ code: 'SESSION_CLOSED' }); // prettier-ignore
    expect((await Charge.findOne({ tenantId: T }).lean()).amountPaise).toBe(
      100,
    );
  });

  it("a fee charge cannot be posted into a closed year, but can into the next", async () => {
    await close("2026-27");
    const item = { studentId: sid(), head: 'tuition', period: '2026-06', dueDate: '2026-06-10', amountPaise: 100 }; // prettier-ignore
    await expect(charges.postBatch(T, '2026-27', [item])).rejects.toMatchObject({ code: 'SESSION_CLOSED' }); // prettier-ignore
    await expect(charges.postBatch(T, '2027-28', [{ ...item, period: '2027-06' }])).resolves.toBe(1); // prettier-ignore
  });

  it("a year whose close has begun is frozen (even if the close failed)", async () => {
    await sessions.ensure(T, "2026-27");
    await sessions.beginClose({ tenantId: T, fy: "2026-27", user });
    await expect(issue("2026-27", "k4")).rejects.toMatchObject({
      code: "SESSION_CLOSED",
    });
  });
});

describe.skipIf(!haveDb)("session close operation on a real database", () => {
  it("only ONE of two simultaneous closes starts", async () => {
    await sessions.ensure(T, "2026-27");
    const res = await Promise.all([
      sessions.beginClose({ tenantId: T, fy: "2026-27", user }),
      sessions.beginClose({ tenantId: T, fy: "2026-27", user }),
    ]);
    expect(res.filter((r) => r.state === "started")).toHaveLength(1);
    expect(res.filter((r) => r.state === "busy")).toHaveLength(1);
  });

  it("after a failure the next attempt RESUMES the same closeId; markClosed needs that id", async () => {
    await sessions.ensure(T, "2026-27");
    const a = await sessions.beginClose({ tenantId: T, fy: "2026-27", user });
    await sessions.setStage({ tenantId: T, fy: '2026-27', closeId: a.closeId, stage: 'failed', error: 'boom' }); // prettier-ignore
    const b = await sessions.beginClose({ tenantId: T, fy: "2026-27", user });
    expect(b).toMatchObject({
      state: "started",
      resumed: true,
      closeId: a.closeId,
    });
    expect(await sessions.markClosed({ tenantId: T, fy: '2026-27', user, summary: {}, closeId: 'someone-else' })).toBeNull(); // prettier-ignore
    expect(await sessions.markClosed({ tenantId: T, fy: '2026-27', user, summary: {}, closeId: a.closeId })).toMatchObject({ status: 'closed' }); // prettier-ignore
    expect(
      (await sessions.beginClose({ tenantId: T, fy: "2026-27", user })).state,
    ).toBe("closed");
  });

  it("carrying is add-only: running it twice writes each Old Fee once, each linked to its source", async () => {
    const items = [
      { studentId: sid(), head: 'old_fees', period: 'opening', dueDate: '2027-04-01', amountPaise: 500 },
      { studentId: sid(), head: 'transport_old', period: 'opening', dueDate: '2027-04-01', amountPaise: 300 },
    ]; // prettier-ignore
    const meta = { fromFy: "2026-27", closeId: "c-1" };
    expect(await charges.postCarry(T, "2027-28", items, meta)).toBe(2);
    expect(await charges.postCarry(T, "2027-28", items, meta)).toBe(2);
    const rows = await Charge.find({ tenantId: T }).lean();
    expect(rows).toHaveLength(2);
    expect(
      rows.every(
        (r) => r.carry.fromFy === "2026-27" && r.carry.closeId === "c-1",
      ),
    ).toBe(true);
  });

  it("the database itself refuses a second carry of the same student/head from the same year", async () => {
    const s = sid();
    const base = { tenantId: T, studentId: s, head: 'old_fees', dueDate: '2027-04-01', amountPaise: 5, carry: { fromFy: '2026-27', closeId: 'c-1' } }; // prettier-ignore
    await Charge.create({ ...base, fy: "2027-28", period: "opening" });
    await expect(Charge.create({ ...base, fy: '2027-28', period: 'other' })).rejects.toMatchObject({ code: 11000 }); // prettier-ignore
  });

  it("an Old Fee entered by hand in the next year is reported as a conflict, a carried one is not", async () => {
    const [a, b] = [sid(), sid()];
    await Charge.create({ tenantId: T, studentId: a, fy: '2027-28', head: 'old_fees', period: 'opening', dueDate: '2027-04-01', amountPaise: 9 }); // prettier-ignore
    await charges.postCarry(T, '2027-28', [{ studentId: b, head: 'old_fees', period: 'opening', dueDate: '2027-04-01', amountPaise: 4 }], { fromFy: '2026-27', closeId: 'c-1' }); // prettier-ignore
    const want = [a, b].map((studentId) => ({ studentId, head: "old_fees" }));
    expect(await charges.carryConflicts(T, "2027-28", want)).toBe(1);
  });
});
