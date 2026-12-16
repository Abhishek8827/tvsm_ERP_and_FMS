import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { moduleDues, planReceipt } from "@erp/shared";
import { Charge } from "../models/Charge.js";
import { FeeStructure } from "../models/FeeStructure.js";
import { Receipt } from "../models/Receipt.js";
import { resetSessionLockCache } from "./sessionLock.js";
import { makeFeeStore, makeReceiptStore } from "./stores.js";

/**
 * Late fee on a real database: the amounts saved on the chart and the months a receipt settled
 * come back from MongoDB exactly, so a month is never charged twice.
 */
let repl;
try {
  repl = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
} catch (err) {
  if (process.env.CI) throw err; // in CI a missing database must FAIL, never skip quietly
  console.warn(
    "[lateFee.db.test] no mongod available, DB tests skipped:",
    err.message,
  );
}
const haveDb = repl !== undefined;
const T = "t-latefee";
const FY = "2026-27";
const feeStore = makeFeeStore();
const receiptStore = makeReceiptStore();
const sid = new mongoose.Types.ObjectId();
const AS_OF = "2026-08-20"; // June and July (due on the 10th) are late; August (10th) too

describe.skipIf(!haveDb)("late fee on a real database", () => {
  beforeAll(async () => {
    await mongoose.connect(repl.getUri(), { dbName: "latefee" });
    await Promise.all([Charge, FeeStructure, Receipt].map((m) => m.init()));
    resetSessionLockCache();
  }, 120_000);
  afterAll(async () => {
    await mongoose.disconnect();
    await repl.stop();
  });

  it("the chart keeps school and bus late fee apart, with the month each starts", async () => {
    await feeStore.save(T, FY, {
      classFees: [
        { classKey: "1", monthlyTuitionPaise: 100000, admissionPaise: 0 },
      ],
      formFeePaise: 0,
      villages: [],
      lateFeeRates: [
        { fromPeriod: "2026-06", schoolPaise: 5000, transportPaise: 3000 },
        { fromPeriod: "2026-08", schoolPaise: 8000, transportPaise: 3000 },
      ],
    });
    const chart = await feeStore.get(T, FY);
    expect(
      chart.lateFeeRates.map((r) => [
        r.fromPeriod,
        r.schoolPaise,
        r.transportPaise,
      ]),
    ).toEqual([
      ["2026-06", 5000, 3000],
      ["2026-08", 8000, 3000],
    ]);
  });

  it("a paid month is settled for good; a waived one too; the receipt remembers why", async () => {
    const chart = await feeStore.get(T, FY);
    const rows = await Charge.insertMany(
      ["2026-06", "2026-07", "2026-08"].map((p) => ({
        tenantId: T,
        studentId: sid,
        fy: FY,
        head: "tuition",
        period: p,
        dueDate: `${p}-10`,
        amountPaise: 100000,
      })),
    );
    const charges = rows.map((c) => ({
      id: String(c._id),
      head: c.head,
      period: c.period,
      dueDate: c.dueDate,
      amount: c.amountPaise,
    }));
    const { receipt } = await receiptStore.issue({
      tenantId: T,
      studentId: sid,
      fy: FY,
      kind: "school",
      idempotencyKey: "k-late-1",
      build: async (prior) => {
        const plan = planReceipt({
          kind: "school",
          charges,
          receipts: prior,
          asOf: AS_OF,
          config: chart,
          input: {
            newPaise: 100000,
            lateFeeWaivePaise: 5000,
            lateFeeRemark: "Father is ill",
          },
        });
        return {
          lines: plan.lines,
          totalPaise: plan.totalPaise,
          lateFee: plan.lateFee,
          dueAfterPaise: plan.dueAfterPaise,
          mode: "cash",
          cashierId: "c1",
          student: { admissionNo: "1", name: "A" },
        };
      },
    });
    // June 5000 + July 5000 + August 8000 = 18000; waived 5000; charged 13000
    expect(receipt.lateFee.calculatedPaise).toBe(18000);
    expect(receipt.lateFee.chargedPaise).toBe(13000);
    expect(receipt.totalPaise).toBe(100000 + 13000);
    expect([...receipt.lateFee.periods]).toEqual([
      "2026-06",
      "2026-07",
      "2026-08",
    ]);

    const prior = await receiptStore.listForStudent(T, sid, FY);
    const after = moduleDues({
      kind: "school",
      charges,
      receipts: prior,
      asOf: AS_OF,
      config: chart,
    });
    expect(after.lateFees.totalPaise).toBe(0); // all three months are settled
    // the bus module is separate: a school receipt does not settle bus late fee
    const bus = moduleDues({
      kind: "transport",
      charges: [{ ...charges[0], id: "bus-june", head: "transport" }], // own id: the school receipt paid the tuition charge
      receipts: prior,
      asOf: AS_OF,
      config: chart,
    });
    expect(bus.lateFees.totalPaise).toBe(3000);
  });
});
