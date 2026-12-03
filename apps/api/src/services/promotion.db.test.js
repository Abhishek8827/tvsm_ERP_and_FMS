import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PromotionLog } from "../models/PromotionLog.js";
import { PromotionRun } from "../models/PromotionRun.js";
import { Student } from "../models/Student.js";
import { buildPlan } from "./promotion.js";
import { makePromotionStore } from "./promotionStore.js";

/** The promotion store on a REAL database. Skipped, loudly, where no mongod can be downloaded. */
let repl;
try {
  repl = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
} catch (err) {
  if (process.env.CI) throw err; // in CI a missing database must FAIL, never skip quietly
  console.warn(
    "[promotion.db.test] no mongod available, DB tests skipped:",
    err.message,
  );
}
const haveDb = repl !== undefined;
const store = makePromotionStore();
const user = { id: "u1", name: "Admin" };
let T;
let n = 0;

beforeAll(async () => {
  if (!repl) return;
  await mongoose.connect(repl.getUri(), { dbName: "test" });
  await Promise.all([PromotionLog.init(), PromotionRun.init(), Student.init()]);
}, 120_000);
afterAll(async () => {
  if (!repl) return;
  await mongoose.disconnect();
  await repl.stop();
});
beforeEach(() => {
  T = `t${(n += 1)}`;
});

const mkStudent = (extra = {}) =>
  Student.create({ tenantId: T, admissionNo: String((n += 1)), name: 'A', nameLower: 'a', classKey: '5', section: 'B', isNewAdmission: true, ...extra }); // prettier-ignore
const itemFor = async (student, decision) =>
  buildPlan({ students: [student.toObject()], decisions: [{ studentId: student._id, ...decision }] }).items[0]; // prettier-ignore
const apply = (item) => store.applyOne({ tenantId: T, fromFy: '2026-27', toFy: '2027-28', runId: 'r1', item, user }); // prettier-ignore

describe.skipIf(!haveDb)("promotion store on a real database", () => {
  it("promotes once: class up, section removed, new-admission cleared, one log entry", async () => {
    const s = await mkStudent();
    expect(await apply(await itemFor(s, { outcome: "promote" }))).toBe("moved");
    const after = await Student.findOne({ tenantId: T, _id: s._id }).lean();
    expect(after).toMatchObject({
      classKey: "6",
      isNewAdmission: false,
      status: "active",
    });
    expect(after.section).toBeUndefined();
    const log = await PromotionLog.findOne({
      tenantId: T,
      studentId: s._id,
    }).lean();
    expect(log).toMatchObject({ outcome: 'promote', before: { classKey: '5', section: 'B' }, after: { classKey: '6' } }); // prettier-ignore
  });

  it("applying the same student again does nothing (never promoted twice)", async () => {
    const s = await mkStudent();
    const item = await itemFor(s, { outcome: "promote" });
    expect(await apply(item)).toBe("moved");
    expect(await apply(item)).toBe("already");
    expect(
      (await Student.findOne({ tenantId: T, _id: s._id }).lean()).classKey,
    ).toBe("6");
    expect(await PromotionLog.countDocuments({ tenantId: T })).toBe(1);
  });

  it("two simultaneous applies of one student move it once", async () => {
    const s = await mkStudent();
    const item = await itemFor(s, { outcome: "promote" });
    const res = await Promise.allSettled([apply(item), apply(item)]);
    expect(
      (await Student.findOne({ tenantId: T, _id: s._id }).lean()).classKey,
    ).toBe("6");
    expect(await PromotionLog.countDocuments({ tenantId: T })).toBe(1);
    expect(res.some((r) => r.status === "fulfilled")).toBe(true);
  });

  it("passed out makes the student inactive with the reason", async () => {
    const s = await mkStudent({ classKey: "12" });
    await apply(await itemFor(s, { outcome: "passed_out" }));
    expect(await Student.findOne({ tenantId: T, _id: s._id }).lean()).toMatchObject({ status: 'inactive', inactiveReason: 'passed_out', classKey: '12' }); // prettier-ignore
  });

  it("a student who changed class meanwhile stops the run and leaves NO log entry (rolled back)", async () => {
    const s = await mkStudent();
    const item = await itemFor(s, { outcome: "promote" });
    await Student.updateOne(
      { tenantId: T, _id: s._id },
      { $set: { classKey: "7" } },
    );
    await expect(apply(item)).rejects.toMatchObject({
      code: "STUDENT_CHANGED",
    });
    expect(await PromotionLog.countDocuments({ tenantId: T })).toBe(0);
    expect(
      (await Student.findOne({ tenantId: T, _id: s._id }).lean()).classKey,
    ).toBe("7");
  });

  it("the log is insert-only", async () => {
    const s = await mkStudent();
    await apply(await itemFor(s, { outcome: "keep" }));
    await expect(PromotionLog.updateOne({ tenantId: T }, { $set: { outcome: 'promote' } })).rejects.toThrow(/immutable/); // prettier-ignore
    await expect(PromotionLog.deleteMany({ tenantId: T })).rejects.toThrow(
      /immutable/,
    );
  });

  it("only ONE of two simultaneous runs starts; a failed run resumes with the same id", async () => {
    const res = await Promise.all([
      store.beginRun({ tenantId: T, fromFy: "2026-27", toFy: "2027-28", user }),
      store.beginRun({ tenantId: T, fromFy: "2026-27", toFy: "2027-28", user }),
    ]);
    expect(res.filter((r) => r.state === "started")).toHaveLength(1);
    expect(res.filter((r) => r.state === "busy")).toHaveLength(1);
    const { runId } = res.find((r) => r.state === "started");
    await store.failRun({
      tenantId: T,
      fromFy: "2026-27",
      runId,
      error: "boom",
    });
    const again = await store.beginRun({
      tenantId: T,
      fromFy: "2026-27",
      toFy: "2027-28",
      user,
    });
    expect(again).toMatchObject({ state: "started", resumed: true, runId });
    await store.finishRun({
      tenantId: T,
      fromFy: "2026-27",
      runId,
      counts: {},
      fees: {},
    });
    expect((await store.beginRun({ tenantId: T, fromFy: '2026-27', toFy: '2027-28', user })).state).toBe('applied'); // prettier-ignore
  });

  it("active students list leaves out a student who took a TC", async () => {
    await mkStudent();
    await mkStudent({ status: "inactive", inactiveReason: "left_with_tc" });
    expect(await store.activeStudents(T)).toHaveLength(1);
  });
});
