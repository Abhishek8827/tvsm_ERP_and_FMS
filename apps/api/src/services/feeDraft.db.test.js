import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Charge } from "../models/Charge.js";
import { FeeRevision } from "../models/FeeRevision.js";
import { FeeStructure } from "../models/FeeStructure.js";
import { postPlans } from "./feePlan.js";
import { loadRevisionPlan } from "./feeRevisions.js";
import { resetSessionLockCache } from "./sessionLock.js";
import { makeChargeStore, makeFeeStore } from "./stores.js";

/**
 * B8 on a real database: a draft chart bills nobody, a final one does, and a change of a locked
 * fee can revise one-time fees (form) and the school's own heads too.
 */
let repl;
try {
  repl = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
} catch (err) {
  if (process.env.CI) throw err; // in CI a missing database must FAIL, never skip quietly
  console.warn(
    "[feeDraft.db.test] no mongod available, DB tests skipped:",
    err.message,
  );
}
const haveDb = repl !== undefined;

const T = "t-feedraft";
const FY = "2027-28";
const deps = {
  feeStore: makeFeeStore(),
  chargeStore: makeChargeStore(),
  studentStore: { activeForPlan: async () => [student] },
};
const student = {
  _id: new mongoose.Types.ObjectId(),
  name: "A",
  admissionNo: "1",
  classKey: "1",
  isNewAdmission: true,
};
const chart = (form, lab) => ({
  classFees: [
    { classKey: "1", monthlyTuitionPaise: 100000, admissionPaise: 0 },
  ],
  formFeePaise: form,
  villages: [],
  dueDay: 10,
  graceDays: 10,
  customHeads: [
    {
      key: "x_lab",
      label: "Lab fee",
      receipt: "school",
      active: true,
      classAmounts: [{ classKey: "1", monthlyPaise: lab }],
    },
  ],
});
const post = () =>
  postPlans({
    deps,
    tenantId: T,
    students: [student],
    fy: FY,
    asOf: "2027-06-30",
  });

describe.skipIf(!haveDb)("fee structure draft and change", () => {
  beforeAll(async () => {
    await mongoose.connect(repl.getUri(), { dbName: "feedraft" });
    await Promise.all([Charge, FeeRevision, FeeStructure].map((m) => m.init()));
    resetSessionLockCache();
  }, 120_000);
  afterAll(async () => {
    await mongoose.disconnect();
    await repl.stop();
  });

  it("a draft charges nobody and is invisible to billing", async () => {
    await deps.feeStore.save(T, FY, { ...chart(10000, 5000), draft: true });
    expect(await deps.feeStore.get(T, FY)).toBeNull();
    expect((await deps.feeStore.getAny(T, FY)).draft).toBe(true);
    await expect(post()).resolves.toMatchObject({ newCharges: 0 });
  });

  it("once final it bills, and a changed fee revises every head", async () => {
    await deps.feeStore.save(T, FY, { draft: false });
    expect((await post()).newCharges).toBe(3); // June tuition, June lab, form
    const plan = await loadRevisionPlan({
      deps,
      tenantId: T,
      fy: FY,
      proposed: { ...chart(20000, 6000), fy: FY },
    });
    expect(plan.items.map((i) => i.head).sort()).toEqual(["form", "x_lab"]);
    await deps.chargeStore.saveRevisions(
      T,
      plan.items.map((i) => ({
        ...i,
        fy: FY,
        batchId: "b1",
        reason: "Test change",
      })),
    );
    const after = await deps.chargeStore.feeChargesForYear(T, FY);
    const amount = (head) => after.find((c) => c.head === head).amountPaise;
    expect([amount("form"), amount("x_lab"), amount("tuition")]).toEqual([
      20000, 6000, 100000,
    ]);
  });
});
