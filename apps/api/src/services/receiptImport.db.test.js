import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Receipt } from "../models/Receipt.js";
import { Student } from "../models/Student.js";
import { SPLIT_STAGES } from "./receiptSplits.js";
import { makeReceiptStore } from "./stores.js";

/** The import store on a REAL database. Skipped, loudly, where no mongod can be downloaded. */
let repl;
try {
  repl = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
} catch (err) {
  if (process.env.CI) throw err; // in CI a missing database must FAIL, never skip quietly
  console.warn(
    "[receiptImport.db.test] no mongod available, DB tests skipped:",
    err.message,
  );
}
const haveDb = repl !== undefined;
const store = makeReceiptStore();
let T;
let n = 0;

beforeAll(async () => {
  if (!repl) return;
  await mongoose.connect(repl.getUri(), { dbName: "test" });
  await Promise.all([Receipt.init(), Student.init()]);
}, 120_000);
afterAll(async () => {
  if (!repl) return;
  await mongoose.disconnect();
  await repl.stop();
});
beforeEach(() => {
  T = `t${(n += 1)}`;
});

const doc = (extra = {}) => ({
  lines: [{ head: "tuition", period: "2026-06", amountPaise: 100000 }],
  lateFee: { calculatedPaise: 0, chargedPaise: 0, periods: [] },
  totalPaise: 100000,
  monthLabel: "June",
  dueAfterPaise: 0,
  mode: "cash",
  payments: [{ mode: "cash", amountPaise: 100000 }],
  cashierId: "u1",
  cashierName: "Imported by Admin",
  issuedAt: new Date("2026-06-02T06:30:00Z"),
  student: { admissionNo: "1", name: "A" },
  ...extra,
});
const save = (studentId, no, extra) =>
  store.issueImported({
    tenantId: T,
    studentId,
    fy: "2026-27",
    kind: "school",
    idempotencyKey: `import:school:${no}`,
    importedNo: no,
    number: `IMP-S-${no}`,
    build: async () => doc(extra),
  });
const mkStudent = () => Student.create({ tenantId: T, admissionNo: String((n += 1)), name: 'A', nameLower: 'a', classKey: '5' }); // prettier-ignore

describe.skipIf(!haveDb)("importing an old receipt on a real database", () => {
  it("saves it with the old number and seq 1,000,000 + number, marked imported", async () => {
    const s = await mkStudent();
    const { receipt, replay } = await save(s._id, 1948);
    expect(replay).toBe(false);
    expect(receipt).toMatchObject({
      number: "IMP-S-1948",
      seq: 1_001_948,
      importedNo: 1948,
      imported: true,
    });
  });
  it("the same receipt imported again is a replay: one row only", async () => {
    const s = await mkStudent();
    await save(s._id, 5);
    const again = await save(s._id, 5);
    expect(again.replay).toBe(true);
    expect(await Receipt.countDocuments({ tenantId: T })).toBe(1);
  });
  it("two imports of the same receipt at once still make one row", async () => {
    const s = await mkStudent();
    await Promise.all([save(s._id, 7), save(s._id, 7), save(s._id, 7)]);
    expect(await Receipt.countDocuments({ tenantId: T })).toBe(1);
  });
  it("importedKeys and studentsWithLiveReceipts tell imported from live receipts", async () => {
    const s = await mkStudent();
    await save(s._id, 9);
    expect([
      ...(await store.importedKeys(T, ["import:school:9", "import:school:10"])),
    ]).toEqual(["import:school:9"]);
    expect(
      (await store.studentsWithLiveReceipts(T, "2026-27", [s._id])).size,
    ).toBe(0);
  });
  it('a "prior" receipt is in the fee history but adds NOTHING to cash or bank', async () => {
    const s = await mkStudent();
    await save(s._id, 11, { mode: "prior", payments: undefined });
    await save(s._id, 12); // a normal imported cash receipt
    const rows = await Receipt.aggregate([{ $match: { tenantId: T } }, ...SPLIT_STAGES, { $group: { _id: '$pay.mode', paise: { $sum: '$pay.amountPaise' } } }]); // prettier-ignore
    expect(rows).toEqual([{ _id: "cash", paise: 100000 }]);
    expect(await Receipt.countDocuments({ tenantId: T })).toBe(2);
  });
  it("the live receipt counter is not touched", async () => {
    const s = await mkStudent();
    await save(s._id, 20);
    expect(await store.nextNumber(T, "school", "2026-27")).toMatch(/S-0001$/);
  });
});
