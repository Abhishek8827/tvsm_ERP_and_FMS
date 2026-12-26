import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Rebate } from "../models/Rebate.js";
import { makeRebateStore } from "./rebateStore.js";

/** Real-database test of deleting a rebate. Skipped (loudly) where no mongod can be downloaded; CI runs it. */
let repl;
try {
  repl = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
} catch (err) {
  if (process.env.CI) throw err;
  console.warn(
    "[rebateStore.db.test] no mongod available, skipped:",
    err.message,
  );
}
const haveDb = repl !== undefined;
const store = makeRebateStore();
const student = new mongoose.Types.ObjectId();

beforeAll(async () => {
  if (!repl) return;
  await mongoose.connect(repl.getUri(), { dbName: "test" });
  await mongoose.syncIndexes();
}, 120_000);
afterAll(async () => {
  if (!repl) return;
  await mongoose.disconnect();
  await repl.stop();
});

const make = (tenantId, status = "active") =>
  Rebate.create({
    tenantId,
    studentId: student,
    fy: "2026-27",
    kind: "school",
    totalPaise: 50000,
    lines: [],
    reason: "Staff child",
    status,
  });

describe.skipIf(!haveDb)("rebate delete on a real database", () => {
  it("deletes an active or a reversed rebate for good, and the student's concession stops counting", async () => {
    const T = `t-${Date.now()}`;
    const a = await make(T);
    const b = await make(T, "reversed");
    expect(await store.activeForStudents(T, [student], "2026-27")).toHaveLength(
      1,
    );
    const gone = await store.remove({ tenantId: T, id: a._id });
    expect(String(gone._id)).toBe(String(a._id));
    expect(await store.findById(T, a._id)).toBeNull();
    expect(await store.activeForStudents(T, [student], "2026-27")).toHaveLength(
      0,
    );
    expect(await store.remove({ tenantId: T, id: b._id })).not.toBeNull();
    expect(await Rebate.countDocuments({ tenantId: T })).toBe(0);
    // Deleting twice finds nothing.
    expect(await store.remove({ tenantId: T, id: a._id })).toBeNull();
  });

  it("never deletes another school's rebate", async () => {
    const T = `t-${Date.now()}-a`;
    const r = await make(T);
    expect(
      await store.remove({ tenantId: `${T}-other`, id: r._id }),
    ).toBeNull();
    expect(await Rebate.countDocuments({ tenantId: T })).toBe(1);
  });
});
