import { MongoMemoryReplSet } from "mongodb-memory-server";
import mongoose from "mongoose";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Charge } from "../models/Charge.js";
import { FeeRevision } from "../models/FeeRevision.js";
import { makeChargeStore } from "./stores.js";

/** Real-database proof of mid-year fee changes: stored insert-only, applied on read, all-or-nothing. */
let repl;
try {
  repl = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
} catch (err) {
  if (process.env.CI) throw err; // in CI a missing database must FAIL, never skip quietly
  console.warn(
    "[feeRevisions.db.test] no mongod available, DB tests skipped:",
    err.message,
  );
}
const haveDb = repl !== undefined;
const T = "t1";
const sid = new mongoose.Types.ObjectId();

describe.skipIf(!haveDb)("fee revisions on a real database", () => {
  const store = makeChargeStore();
  let june;
  let july;
  beforeAll(async () => {
    await mongoose.connect(repl.getUri(), { dbName: "rev_test" });
    await Charge.init();
    await FeeRevision.init();
    [june, july] = await Charge.insertMany(
      ["2026-06", "2026-07"].map((period) => ({
        tenantId: T,
        studentId: sid,
        fy: "2026-27",
        head: "tuition",
        period,
        dueDate: `${period}-10`,
        amountPaise: 100_000,
      })),
    );
  });
  afterAll(async () => {
    await mongoose.disconnect();
    await repl?.stop();
  });

  const rev = (charge, delta, seq, batchId = "b1") => ({
    studentId: sid,
    fy: "2026-27",
    head: "tuition",
    period: charge.period,
    chargeId: charge._id,
    dueDate: charge.dueDate,
    previousPaise: 100_000,
    newPaise: 100_000 + delta,
    deltaPaise: delta,
    seq,
    batchId,
    reason: "Fee raised",
  });

  it("before any revision, charges are exactly as posted", async () => {
    const list = await store.listForStudent(T, sid, "2026-27");
    expect(list.map((c) => c.amountPaise)).toEqual([100_000, 100_000]);
    expect(list[0].revisionPaise).toBeUndefined();
  });

  it("a revision changes what the engine sees; the posted charge itself is untouched", async () => {
    expect(
      await store.saveRevisions(T, [
        rev(june, 20_000, 1),
        rev(july, 20_000, 1),
      ]),
    ).toBe(2);
    const list = await store.listForStudent(T, sid, "2026-27");
    expect(list.map((c) => c.amountPaise)).toEqual([120_000, 120_000]);
    expect(list[0]).toMatchObject({
      postedPaise: 100_000,
      revisionPaise: 20_000,
      dueDate: "2026-06-10",
    });
    expect(
      (await Charge.collection.findOne({ _id: june._id })).amountPaise,
    ).toBe(100_000);
    const year = await store.feeChargesForYear(T, "2026-27");
    expect(year.every((c) => c.revisionCount === 1)).toBe(true);
  });

  it("the same change can never be applied twice, and a clash saves nothing at all", async () => {
    const other = new mongoose.Types.ObjectId();
    const fresh = await Charge.create({
      tenantId: T,
      studentId: other,
      fy: "2026-27",
      head: "tuition",
      period: "2026-06",
      dueDate: "2026-06-10",
      amountPaise: 100_000,
    });
    await expect(
      store.saveRevisions(T, [
        { ...rev(fresh, 5_000, 1), studentId: other },
        rev(june, 20_000, 1, "b2"), // seq 1 already used for this charge
      ]),
    ).rejects.toMatchObject({ code: "REVISION_CHANGED" });
    expect(
      await FeeRevision.countDocuments({ tenantId: T, chargeId: fresh._id }),
    ).toBe(0);
  });

  it("revisions are insert-only", async () => {
    await expect(
      FeeRevision.updateOne({ tenantId: T }, { $set: { deltaPaise: 1 } }),
    ).rejects.toThrow();
  });
});
