import { getFinancialYear, nextFy } from "@erp/shared";
import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Charge } from "../models/Charge.js";
import { NewAdmission } from "../models/NewAdmission.js";
import { Rebate } from "../models/Rebate.js";
import { Receipt } from "../models/Receipt.js";
import { Student } from "../models/Student.js";
import { makeAdmissionStore } from "./admissionStore.js";
import { makePromotionStore } from "./promotionStore.js";
import { makeChargeStore, makeStudentStore } from "./stores.js";

/**
 * Real-database test of next-year admissions: what Admit saves, when the fee start may be
 * changed (and what that removes), and who takes part in the year's promotion.
 */
let repl;
try {
  repl = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
} catch (err) {
  if (process.env.CI) throw err; // in CI a missing database must FAIL, never skip quietly
  console.warn(
    "[feeStart.db.test] no mongod available, DB tests skipped:",
    err.message,
  );
}
const haveDb = repl !== undefined;

const fy = getFinancialYear(new Date());
const next = nextFy(fy);
const students = makeStudentStore();
const charges = makeChargeStore();
const T = "t-feestart";
let n = 0;
const child = (extra = {}) => {
  n += 1;
  return Student.create({
    tenantId: T,
    admissionNo: String(n),
    name: `C${n}`,
    nameLower: `c${n}`,
    classKey: "1",
    ...extra,
  });
};
const month = (period, head = "tuition") => ({
  head,
  period,
  dueDate: `${period}-15`,
  amount: 100000,
});
const count = (studentId) => Charge.countDocuments({ tenantId: T, studentId });
const move = (id, feeStartSession) =>
  students.setFeeStart({ tenantId: T, id: String(id), feeStartSession, fy });

describe.skipIf(!haveDb)("next-year admissions on a real database", () => {
  beforeAll(async () => {
    await mongoose.connect(repl.getUri(), { dbName: "feestart" });
    await Promise.all(
      [Student, Charge, Receipt, Rebate, NewAdmission].map((m) => m.init()),
    );
  }, 120_000);
  afterAll(async () => {
    await mongoose.disconnect();
    await repl.stop();
  });

  it("moving the start forward removes this year's unpaid fees; moving back clears it", async () => {
    const s = await child();
    const year = fy.slice(0, 4);
    await charges.postMany(T, s._id, fy, [
      month(`${year}-06`),
      month(`${year}-07`),
    ]);
    expect(await move(s._id, next)).toBe(2);
    expect(await count(s._id)).toBe(0);
    expect(
      (await Student.findOne({ tenantId: T, _id: s._id }).lean())
        .feeStartSession,
    ).toBe(next);
    // Editing only the fee start leaves nothing else to save: the plain update must cope.
    expect((await students.update(T, String(s._id), {})).name).toBe(s.name);
    expect(await move(s._id, null)).toBe(0);
    expect(
      (await Student.findOne({ tenantId: T, _id: s._id }).lean())
        .feeStartSession,
    ).toBeUndefined();
  });

  it.each([
    ["a receipt", (s) => Receipt.collection.insertOne({ tenantId: T, studentId: s._id })],
    ["a rebate", (s) => Rebate.collection.insertOne({ tenantId: T, studentId: s._id })],
    ["an old fee", (s) => charges.postMany(T, s._id, fy, [month("opening", "old_fees")])],
  ])("refuses, changing nothing, when the student has %s", async (_what, give) => {
    const s = await child();
    await charges.postMany(T, s._id, fy, [month(`${fy.slice(0, 4)}-06`)]);
    await give(s);
    const before = await count(s._id);
    await expect(move(s._id, next)).rejects.toMatchObject({
      code: "FEE_START_LOCKED",
    });
    expect(await count(s._id)).toBe(before);
    expect(
      (await Student.findOne({ tenantId: T, _id: s._id }).lean()).feeStartSession,
    ).toBeUndefined();
  }); // prettier-ignore

  it("Admit marks a child of a later session, and only that one", async () => {
    const store = makeAdmissionStore();
    const user = { id: "u1", name: "Asha" };
    const admit = async (session, tenantId) => {
      const { admission } = await store.create({
        tenantId,
        session,
        idempotencyKey: `k-${tenantId}-abcdefgh`,
        user,
        data: {
          name: "Riya",
          classKey: "1",
          formSubmittedOn: "2026-11-01",
          formFeePaise: 100,
          admissionFeePaise: 100,
        },
      });
      const out = await store.admit({
        tenantId,
        id: admission._id,
        scholarNo: "1",
        user,
      });
      return Student.findOne({ tenantId, _id: out.studentId }).lean();
    };
    expect((await admit("2099-00", "t-later")).feeStartSession).toBe("2099-00");
    expect((await admit(fy, "t-now")).feeStartSession).toBeUndefined();
  });

  it("this year's promotion leaves next-year admissions out, a later one takes them", async () => {
    await Student.deleteMany({ tenantId: T });
    const old = await child();
    const later = await child({ feeStartSession: next });
    const promotion = makePromotionStore();
    const ids = async (from) =>
      (await promotion.activeStudents(T, from)).map((s) => String(s._id));
    expect(await ids(fy)).toEqual([String(old._id)]);
    expect((await ids(next)).sort()).toEqual(
      [String(old._id), String(later._id)].sort(),
    );
  });
});
