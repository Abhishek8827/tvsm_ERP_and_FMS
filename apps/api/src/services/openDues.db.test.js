import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Charge } from "../models/Charge.js";
import { Rebate } from "../models/Rebate.js";
import { Receipt } from "../models/Receipt.js";
import { SessionYear } from "../models/SessionYear.js";
import { olderOpenDues, unclosedYears } from "./openDues.js";
import { makeRebateStore } from "./rebateStore.js";
import { giveRebate } from "./rebates.js";
import { resetSessionLockCache } from "./sessionLock.js";
import { makeSessionStore } from "./sessionStore.js";
import {
  makeAdvanceStore,
  makeChargeStore,
  makeReceiptStore,
} from "./stores.js";

/**
 * B9 on a real database: unpaid fees of an older year that is not closed are found, a rebate can
 * take off every kind of fee (form and the school's own heads too), and closing ends the block.
 */
let repl;
try {
  repl = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
} catch (err) {
  if (process.env.CI) throw err; // in CI a missing database must FAIL, never skip quietly
  console.warn(
    "[openDues.db.test] no mongod available, DB tests skipped:",
    err.message,
  );
}
const haveDb = repl !== undefined;

const T = "t-opendues";
const chart = {
  customHeads: [
    { key: "x_lab", label: "Lab fee", receipt: "school", active: true },
  ],
};
const deps = {
  chargeStore: makeChargeStore(),
  advanceStore: makeAdvanceStore(),
  receiptStore: makeReceiptStore(),
  sessionStore: makeSessionStore(),
  rebateStore: makeRebateStore(),
  feeStore: { get: async () => chart },
  auditStore: { append: async () => {} },
};
const req = {
  user: { id: "u1", name: "Admin", role: "admin", tenantId: T },
  get: () => undefined,
};
const student = {
  _id: new mongoose.Types.ObjectId(),
  name: "A",
  admissionNo: "1",
  classKey: "1",
};
const due = (tenantId = T) =>
  olderOpenDues({
    deps,
    tenantId,
    student,
    currentFy: "2027-28",
    asOf: "2027-04-05",
  });
const fee = (head, period, amount) => ({
  head,
  period,
  dueDate: `${period}-15`,
  amount,
});

describe.skipIf(!haveDb)("older open years on a real database", () => {
  beforeAll(async () => {
    await mongoose.connect(repl.getUri(), { dbName: "opendues" });
    await Promise.all(
      [Charge, Receipt, Rebate, SessionYear].map((m) => m.init()),
    );
    resetSessionLockCache();
    await deps.chargeStore.postMany(T, student._id, "2026-27", [
      fee("tuition", "2027-03", 300000),
      fee("form", "2026-06", 10000),
      fee("x_lab", "2027-03", 50000),
    ]);
  }, 120_000);
  afterAll(async () => {
    await mongoose.disconnect();
    await repl.stop();
  });

  it("finds the unpaid amount of the old year, for this school only", async () => {
    expect(await due()).toEqual([{ fy: "2026-27", duePaise: 360000 }]);
    expect(await due("another-school")).toEqual([]);
  });

  it("form and extra-head fees can be taken off by an Admin rebate", async () => {
    const give = (type, amountPaise) =>
      giveRebate({
        deps,
        req,
        student,
        fy: "2026-27",
        type,
        amountPaise,
        reason: "Cannot be collected",
        adjustOn: "oldest",
      });
    await give("admission", 10000); // the form fee
    await give("school", 350000); // tuition and the lab fee
    expect(await due()).toEqual([]);
  });

  it("a year that is closed is not counted any more", async () => {
    await deps.chargeStore.postMany(T, student._id, "2026-27", [
      fee("tuition", "2027-02", 100000),
    ]);
    const years = () => unclosedYears(deps, T, ["2026-27"], "2027-28");
    expect(await years()).toEqual(["2026-27"]);
    const user = req.user;
    await deps.sessionStore.ensure(T, "2026-27");
    const { closeId } = await deps.sessionStore.beginClose({
      tenantId: T,
      fy: "2026-27",
      user,
    });
    expect(await years()).toEqual(["2026-27"]); // half way still counts
    await deps.sessionStore.markClosed({
      tenantId: T,
      fy: "2026-27",
      closeId,
      user,
      summary: {},
    });
    expect(await years()).toEqual([]);
    expect(await due()).toEqual([]);
  });
});
