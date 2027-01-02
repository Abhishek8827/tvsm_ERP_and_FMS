import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { istDateString } from "@erp/shared";
import { Receipt } from "../models/Receipt.js";
import { Student } from "../models/Student.js";
import { makeReceiptStore } from "./stores.js";

/**
 * Real-database test of the riskiest code in the system: issuing a receipt inside a transaction
 * (gap-free numbers, idempotency, rollback, immutability). Uses an in-memory MongoDB replica set
 * (transactions need one). Where no mongod can be downloaded the tests are skipped, loudly.
 */
let repl;
try {
  repl = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
} catch (err) {
  if (process.env.CI) throw err; // in CI a missing database must FAIL, never skip quietly
  console.warn(
    "[receiptStore.db.test] no mongod available, DB tests skipped:",
    err.message,
  );
}
const haveDb = repl !== undefined;
const store = makeReceiptStore();
const T = "tvsm";
const FY = "2026-27";

beforeAll(async () => {
  if (!repl) return;
  await mongoose.connect(repl.getUri(), { dbName: "test" });
  // Make sure indexes exist (unique number / key) before the first insert.
  await Receipt.init();
}, 120_000);
afterAll(async () => {
  if (!repl) return;
  await mongoose.disconnect();
  await repl.stop();
});

const doc = (extra = {}) => ({
  lines: [{ head: "tuition", amountPaise: 100000 }],
  totalPaise: 100000,
  dueAfterPaise: 0,
  mode: "cash",
  cashierId: "c1",
  student: { admissionNo: "1", name: "A" },
  ...extra,
});
const issue = (studentId, kind, key, build = async () => doc(), audit) =>
  store.issue({
    tenantId: T,
    studentId,
    fy: FY,
    kind,
    idempotencyKey: key,
    build,
    audit,
  });

describe.skipIf(!haveDb)("receipt store on a real database", () => {
  it("gives gap-free numbers per kind, in order", async () => {
    const sid = new mongoose.Types.ObjectId();
    const a = await issue(sid, "school", "k-seq-1");
    const b = await issue(sid, "school", "k-seq-2");
    const t = await issue(sid, "transport", "k-seq-3");
    expect(a.receipt.seq + 1).toBe(b.receipt.seq);
    expect(b.receipt.number).toBe(
      `${FY}/S-${String(b.receipt.seq).padStart(4, "0")}`,
    );
    expect(t.receipt.number).toBe(`${FY}/T-0001`);
  });

  it("the same Idempotency-Key returns the same receipt and creates nothing new", async () => {
    const sid = new mongoose.Types.ObjectId();
    const first = await issue(sid, "school", "k-idem");
    const again = await issue(sid, "school", "k-idem");
    expect(again.replay).toBe(true);
    expect(String(again.receipt._id)).toBe(String(first.receipt._id));
    expect(
      await Receipt.countDocuments({ tenantId: T, idempotencyKey: "k-idem" }),
    ).toBe(1);
  });

  it("a refused payment (build throws) saves nothing and does not use up a number", async () => {
    const sid = new mongoose.Types.ObjectId();
    const before = await issue(sid, "school", "k-before");
    await expect(
      issue(sid, "school", "k-refused", async () => {
        throw new Error("rule broken");
      }),
    ).rejects.toThrow("rule broken");
    const after = await issue(sid, "school", "k-after");
    expect(after.receipt.seq).toBe(before.receipt.seq + 1);
    expect(
      await Receipt.countDocuments({
        tenantId: T,
        idempotencyKey: "k-refused",
      }),
    ).toBe(0);
  });

  it("if the audit entry cannot be saved, the receipt is rolled back too", async () => {
    const sid = new mongoose.Types.ObjectId();
    await expect(
      issue(
        sid,
        "school",
        "k-noaudit",
        async () => doc(),
        async () => {
          throw new Error("audit down");
        },
      ),
    ).rejects.toThrow("audit down");
    expect(
      await Receipt.countDocuments({
        tenantId: T,
        idempotencyKey: "k-noaudit",
      }),
    ).toBe(0);
  });

  it("five payments at the same moment get five different numbers with no gaps", async () => {
    const sid = new mongoose.Types.ObjectId();
    const results = await Promise.all(
      [1, 2, 3, 4, 5].map((n) => issue(sid, "school", `k-par-${n}`)),
    );
    const seqs = results.map((r) => r.receipt.seq).sort((a, b) => a - b);
    expect(new Set(seqs).size).toBe(5);
    expect(seqs[4] - seqs[0]).toBe(4);
  });

  it("an issued receipt can never be changed or deleted", async () => {
    const sid = new mongoose.Types.ObjectId();
    const { receipt } = await issue(sid, "school", "k-immutable");
    await expect(
      Receipt.updateOne(
        { tenantId: T, _id: receipt._id },
        { totalPaise: 1 },
      ).exec(),
    ).rejects.toThrow(/immutable/);
    await expect(Receipt.deleteMany({ tenantId: T }).exec()).rejects.toThrow(
      /immutable/,
    );
  });

  it("a receipt cancelled the same day stops counting, keeps its number, shows who cancelled it, and cannot be cancelled twice", async () => {
    const sid = new mongoose.Types.ObjectId();
    const { receipt } = await issue(sid, "school", "k-cancel");
    const user = { id: "c1", name: "Cashier" };
    expect(await store.listForStudent(T, sid, FY)).toHaveLength(1);
    const done = await store.cancelDirect({
      tenantId: T,
      receipt,
      reason: "Wrong amount",
      user,
    });
    expect(done.status).toBe("cancelled");
    expect(
      await store.cancelDirect({ tenantId: T, receipt, reason: "again", user }),
    ).toBeNull();
    expect(await store.listForStudent(T, sid, FY)).toHaveLength(0);
    const after = await store.findById(T, receipt._id);
    expect(after.number).toBe(receipt.number);
    expect(after.cancellation).toMatchObject({
      status: "cancelled",
      reason: "Wrong amount",
      decidedByName: "Cashier",
    });
    const list = await store.list({
      tenantId: T,
      status: "cancelled",
      page: 1,
      pageSize: 50,
    });
    const row = list.rows.find((r) => String(r._id) === String(receipt._id));
    expect(row.status).toBe("cancelled");
    expect(row.cancellation.decidedByName).toBe("Cashier");
  });

  it("a correction note sits beside the receipt: the receipt is unchanged, notes are insert-only, and a failed audit saves nothing", async () => {
    const sid = new mongoose.Types.ObjectId();
    const { receipt } = await issue(sid, "school", "k-note");
    const user = { id: "a1", name: "Admin" };
    const note = await store.addNote({
      tenantId: T,
      receipt,
      note: "Wrong head",
      user,
    });
    expect(note.receiptNumber).toBe(receipt.number);
    const list = await store.listNotes(T, receipt._id);
    expect(list.map((n) => n.note)).toEqual(["Wrong head"]);
    expect(await store.listNotes("other-tenant", receipt._id)).toHaveLength(0);
    const after = await store.findById(T, receipt._id);
    expect(after.totalPaise).toBe(receipt.totalPaise);
    expect(after.cancellation).toBeNull();
    const { ReceiptNote } = await import("../models/ReceiptNote.js");
    await expect(
      ReceiptNote.updateOne({ tenantId: T, _id: note._id }, { note: "x" }),
    ).rejects.toThrow(/immutable/);
    await expect(
      ReceiptNote.deleteOne({ tenantId: T, _id: note._id }),
    ).rejects.toThrow(/immutable/);
    await expect(
      store.addNote({
        tenantId: T,
        receipt,
        note: "Second",
        user,
        audit: async () => {
          throw new Error("audit down");
        },
      }),
    ).rejects.toThrow("audit down");
    expect(await store.listNotes(T, receipt._id)).toHaveLength(1);
  });

  it("a receipt of an earlier IST day cannot be cancelled, whoever asks; nothing is written", async () => {
    const sid = new mongoose.Types.ObjectId();
    const { receipt } = await issue(sid, "school", "k-old-day");
    const tomorrow = new Date(Date.now() + 26 * 3600 * 1000);
    await expect(
      store.cancelDirect({
        tenantId: T,
        receipt,
        reason: "Wrong amount",
        user: { id: "a1", name: "Admin" },
        now: tomorrow,
      }),
    ).rejects.toMatchObject({ code: "CANCEL_ONLY_SAME_DAY" });
    expect(await store.listForStudent(T, sid, FY)).toHaveLength(1);
    expect((await store.findById(T, receipt._id)).cancellation).toBeNull();
  });

  it("if the audit entry cannot be saved, the cancellation is rolled back", async () => {
    const sid = new mongoose.Types.ObjectId();
    const { receipt } = await issue(sid, "school", "k-cancel-noaudit");
    await expect(
      store.cancelDirect({
        tenantId: T,
        receipt,
        reason: "Wrong amount",
        user: { id: "a1", name: "Admin" },
        audit: async () => {
          throw new Error("audit down");
        },
      }),
    ).rejects.toThrow("audit down");
    expect(await store.listForStudent(T, sid, FY)).toHaveLength(1);
  });

  it("cancelledOn counts the receipts cancelled on one IST day and adds their totals", async () => {
    const sid = new mongoose.Types.ObjectId();
    const { receipt } = await issue(sid, "school", "k-cancelled-on");
    await store.cancelDirect({
      tenantId: T,
      receipt,
      reason: "Wrong amount",
      user: { id: "a1", name: "Admin" },
    });
    const today = istDateString(new Date());
    const out = await store.cancelledOn({ tenantId: T, date: today });
    expect(out.count).toBeGreaterThanOrEqual(1);
    expect(out.totalPaise).toBeGreaterThanOrEqual(100000);
    expect(
      await store.cancelledOn({ tenantId: "other-school", date: today }),
    ).toEqual({ count: 0, totalPaise: 0 });
    expect(
      await store.cancelledOn({ tenantId: T, date: "2020-01-01" }),
    ).toEqual({ count: 0, totalPaise: 0 });
  });

  it("searching by a student's CURRENT name finds the receipts written under the old name", async () => {
    const stu = await Student.create({
      tenantId: T,
      admissionNo: "9001",
      name: "Rahul New Name",
      nameLower: "rahul new name",
      classKey: "6",
      fatherName: "F",
      gender: "MALE",
      dob: "2015-01-01",
    });
    await issue(stu._id, "school", "k-rename-1", async () =>
      doc({ student: { admissionNo: "9001", name: "Rahul Old Name" } }),
    );
    const byNew = await store.list({
      tenantId: T,
      q: "new name",
      page: 1,
      pageSize: 20,
    });
    expect(
      byNew.rows.some((r) => String(r.studentId) === String(stu._id)),
    ).toBe(true);
    const byOld = await store.list({
      tenantId: T,
      q: "old name",
      page: 1,
      pageSize: 20,
    });
    expect(
      byOld.rows.some((r) => String(r.studentId) === String(stu._id)),
    ).toBe(true);
  });
});
