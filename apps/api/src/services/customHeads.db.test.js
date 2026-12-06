import { MongoMemoryReplSet } from "mongodb-memory-server";
import mongoose from "mongoose";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Charge } from "../models/Charge.js";
import { FeeStructure } from "../models/FeeStructure.js";
import { makeChargeStore, makeFeeStore } from "./stores.js";

/** Real-database proof that the school's own fee heads are stored, billed once and listed back. */
let repl;
try {
  repl = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
} catch (err) {
  if (process.env.CI) throw err; // in CI a missing database must FAIL, never skip quietly
  console.warn(
    "[customHeads.db.test] no mongod available, DB tests skipped:",
    err.message,
  );
}
const haveDb = repl !== undefined;
const T = "t1";
const sid = new mongoose.Types.ObjectId();

describe.skipIf(!haveDb)("custom fee heads on a real database", () => {
  beforeAll(async () => {
    await mongoose.connect(repl.getUri(), { dbName: "heads_test" });
    await Charge.init();
    await FeeStructure.init();
  });
  afterAll(async () => {
    await mongoose.disconnect();
    await repl?.stop();
  });

  it("the chart keeps the heads, their receipt and class amounts", async () => {
    const store = makeFeeStore();
    await store.save(T, "2026-27", {
      classFees: [
        { classKey: "1", monthlyTuitionPaise: 100000, admissionPaise: 0 },
      ],
      formFeePaise: 0,
      villages: [],
      customHeads: [
        {
          key: "x_lab",
          label: "Lab Fee",
          receipt: "school",
          active: true,
          fromPeriod: "2026-08",
          classAmounts: [{ classKey: "1", monthlyPaise: 20000 }],
        },
      ],
    });
    const got = await store.get(T, "2026-27");
    expect(got.customHeads[0]).toMatchObject({
      key: "x_lab",
      receipt: "school",
      fromPeriod: "2026-08",
    });
    expect(got.customHeads[0].classAmounts[0].monthlyPaise).toBe(20000);
    // saving again without the list leaves the heads alone
    await store.save(T, "2026-27", { formFeePaise: 5 });
    expect((await store.get(T, "2026-27")).customHeads).toHaveLength(1);
  });

  it("a bad head key or a bad receipt is refused by the database model", async () => {
    await expect(
      FeeStructure.create({
        tenantId: T, fy: "2027-28", classFees: [], formFeePaise: 0, villages: [],
        customHeads: [{ key: "labfee", label: "Lab", receipt: "school" }],
      }),
    ).rejects.toThrow();
    await expect(
      FeeStructure.create({
        tenantId: T, fy: "2027-28", classFees: [], formFeePaise: 0, villages: [],
        customHeads: [{ key: "x_lab", label: "Lab", receipt: "other" }],
      }),
    ).rejects.toThrow();
  }); // prettier-ignore

  it("a charge of a custom head is stored once per month, and an unknown head is refused", async () => {
    const store = makeChargeStore();
    const rows = ["2026-08", "2026-09"].map((period) => ({
      head: "x_lab",
      period,
      dueDate: `${period}-10`,
      amount: 20000,
    }));
    expect(await store.postMany(T, sid, "2026-27", rows)).toBe(2);
    expect(await store.postMany(T, sid, "2026-27", rows)).toBe(0); // again: nothing doubled
    expect(await store.headHasCharges(T, "2026-27", "x_lab")).toBe(true);
    expect(await store.headHasCharges(T, "2026-27", "x_other")).toBe(false);
    const list = await store.listForStudent(T, sid, "2026-27");
    expect(list.map((c) => [c.head, c.amountPaise])).toEqual([
      ["x_lab", 20000],
      ["x_lab", 20000],
    ]);
    await expect(
      Charge.create({
        tenantId: T,
        studentId: sid,
        fy: "2026-27",
        head: "bogus",
        period: "2026-08",
        dueDate: "2026-08-10",
        amountPaise: 100,
      }),
    ).rejects.toThrow(/Unknown fee head/);
  });
});
