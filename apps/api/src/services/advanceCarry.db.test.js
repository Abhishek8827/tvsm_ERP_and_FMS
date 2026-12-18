import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { moduleDues, planReceipt } from "@erp/shared";
import { AdvanceCarry } from "../models/AdvanceCarry.js";
import { Charge } from "../models/Charge.js";
import { Receipt } from "../models/Receipt.js";
import { resetSessionLockCache } from "./sessionLock.js";
import { makeAdvanceStore, makeReceiptStore } from "./stores.js";

/**
 * Advance carried from a closed year, on a real database: it is saved once, comes back per
 * school and tenant, cannot be edited, and the fee engine uses it with real receipts.
 */
let repl;
try {
  repl = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
} catch (err) {
  if (process.env.CI) throw err; // in CI a missing database must FAIL, never skip quietly
  console.warn(
    "[advanceCarry.db.test] no mongod available, DB tests skipped:",
    err.message,
  );
}
const haveDb = repl !== undefined;
const T = "t-advance";
const OTHER = "t-other-school";
const FY = "2026-27";
const store = makeAdvanceStore();
const receiptStore = makeReceiptStore();
const sid = new mongoose.Types.ObjectId();

describe.skipIf(!haveDb)("advance carry on a real database", () => {
  beforeAll(async () => {
    await mongoose.connect(repl.getUri(), { dbName: "advancecarry" });
    await Promise.all([AdvanceCarry, Charge, Receipt].map((m) => m.init()));
    resetSessionLockCache();
  }, 120_000);
  afterAll(async () => {
    await mongoose.disconnect();
    await repl.stop();
  });

  it("is written once; a retry adds nothing; each school sees only its own", async () => {
    const items = [
      { studentId: sid, head: "tuition", amountPaise: 150000 },
      { studentId: sid, head: "transport", amountPaise: 20000 },
    ];
    const first = await store.postCarry(T, FY, items, {
      fromFy: "2025-26",
      closeId: "close-1",
    });
    const again = await store.postCarry(T, FY, items, {
      fromFy: "2025-26",
      closeId: "close-1",
    });
    expect(first).toBe(2);
    expect(again).toBe(2); // nothing doubled
    const mine = await store.listForStudent(T, sid, FY);
    expect(mine.sort((a, b) => a.head.localeCompare(b.head))).toEqual([
      { head: "transport", amount: 20000 },
      { head: "tuition", amount: 150000 },
    ]);
    expect(await store.listForStudent(OTHER, sid, FY)).toEqual([]);
    expect(await store.listForStudent(T, sid, "2027-28")).toEqual([]);
    const many = await store.listForStudents(T, [sid], FY);
    expect(many.get(String(sid))).toHaveLength(2);
  });

  it("cannot be edited or deleted afterwards (insert-only)", async () => {
    await expect(
      AdvanceCarry.updateOne({ tenantId: T }, { amountPaise: 1 }),
    ).rejects.toThrow(/immutable/i);
    await expect(AdvanceCarry.deleteMany({ tenantId: T })).rejects.toThrow(
      /immutable/i,
    );
  });

  it("the fee engine uses it with real charges: Old Fees first, then tuition; the receipt is smaller", async () => {
    const rows = await Charge.insertMany([
      {
        tenantId: T,
        studentId: sid,
        fy: FY,
        head: "old_fees",
        period: "opening",
        dueDate: "2026-04-01",
        amountPaise: 100000,
      },
      {
        tenantId: T,
        studentId: sid,
        fy: FY,
        head: "tuition",
        period: "2026-06",
        dueDate: "2026-06-10",
        amountPaise: 100000,
      },
    ]);
    const charges = rows.map((c) => ({
      id: String(c._id),
      head: c.head,
      period: c.period,
      dueDate: c.dueDate,
      amount: c.amountPaise,
    }));
    const advances = await store.listForStudent(T, sid, FY);
    const dues = moduleDues({
      kind: "school",
      charges,
      receipts: [],
      asOf: "2026-06-20",
      advances,
    });
    // 1500 advance: Old Fees 1000 cleared, tuition 500 adjusted
    expect(dues.totals).toMatchObject({
      adjusted: 150000,
      paid: 0,
      outstanding: 50000,
    });
    const { receipt } = await receiptStore.issue({
      tenantId: T,
      studentId: sid,
      fy: FY,
      kind: "school",
      idempotencyKey: "k-adv-1",
      build: async (prior) => {
        const plan = planReceipt({
          kind: "school",
          charges,
          receipts: prior,
          asOf: "2026-06-20",
          advances,
          input: { newPaise: 50000 },
        });
        return {
          lines: plan.lines,
          totalPaise: plan.totalPaise,
          dueAfterPaise: plan.dueAfterPaise,
          mode: "cash",
          cashierId: "c1",
          student: { admissionNo: "1", name: "A" },
        };
      },
    });
    expect(receipt.totalPaise).toBe(50000); // cash received is only the part the advance did not cover
    const prior = await receiptStore.listForStudent(T, sid, FY);
    const after = moduleDues({
      kind: "school",
      charges,
      receipts: prior,
      asOf: "2026-06-20",
      advances,
    });
    expect(after.totals.outstanding).toBe(0);
    expect(after.totals.paid).toBe(50000); // paid = real money; adjusted stays separate
    expect(after.totals.adjusted).toBe(150000);
  });
});
