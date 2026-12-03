import { afterAll, beforeAll, describe, expect, it } from "vitest";
import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import { PayrollEntry } from "../models/PayrollEntry.js";
import { PayrollRun } from "../models/PayrollRun.js";
import { makePayrollStore } from "./payrollStore.js";

let rs, store, canRun = true; // prettier-ignore
beforeAll(async () => {
  try {
    rs = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await mongoose.connect(rs.getUri());
    store = makePayrollStore();
    await PayrollRun.init();
    await PayrollEntry.init(); // build the unique index before testing it
  } catch (err) {
    if (process.env.CI) throw err; // in CI a missing database must FAIL, never skip quietly
    canRun = false;
  }
}, 120000);
afterAll(async () => {
  await mongoose.disconnect();
  await rs?.stop();
});

const T = "tvsm";
const timings = (r = "07:50") =>
  Object.fromEntries(
    ["principal", "teaching", "admin", "non_teaching", "part_time"].map((g) => [g, { reportTime: r, lcGraceMinutes: 10, halfDayLateMinutes: 50, leaveTime: "14:15" }]), // prettier-ignore
  );

describe("payroll store (needs mongod)", () => {
  it("saves settings once per month and finds the latest earlier one", async (ctx) => {
    if (!canRun) return ctx.skip();
    await store.saveSettings(T, "2026-09", {
      timings: timings("08:00"),
      holidays: [],
    });
    await store.saveSettings(T, "2026-10", {
      timings: timings(),
      holidays: [{ date: "2026-10-02", name: "G" }],
    });
    await store.saveSettings(T, "2026-10", {
      timings: timings("08:10"),
      holidays: [],
    });
    expect(
      (await store.getSettings(T, "2026-10")).timings.teaching.reportTime,
    ).toBe("08:10");
    expect((await store.latestSettingsBefore(T, "2026-10")).month).toBe(
      "2026-09",
    );
    expect(await store.latestSettingsBefore(T, "2026-09")).toBeNull();
    expect(await store.getSettings("other", "2026-10")).toBeNull();
  });
  it("keeps one attendance per month; a new upload replaces it", async (ctx) => {
    if (!canRun) return ctx.skip();
    const emp = { employeeId: new mongoose.Types.ObjectId(), empCode: "1", name: "A", group: "teaching", header: {}, days: [{ day: 1, in: "07:45", out: "14:30", status: "P" }] }; // prettier-ignore
    await store.saveAttendance(T, "2026-10", {
      fileHash: "a",
      employees: [emp],
    });
    await store.saveAttendance(T, "2026-10", {
      fileHash: "b",
      employees: [emp, emp],
    });
    const doc = await store.getAttendance(T, "2026-10");
    expect(doc.fileHash).toBe("b");
    expect(doc.employees).toHaveLength(2);
    expect(
      await mongoose.connection
        .collection("payrollattendances")
        .countDocuments({ month: "2026-10" }),
    ).toBe(1);
  });
  it("leave and forgiven-punch days are unique per employee; advances can repeat", async (ctx) => {
    if (!canRun) return ctx.skip();
    const e = new mongoose.Types.ObjectId();
    const base = { employeeId: e, month: "2026-10" };
    await store.addEntry(T, { ...base, type: "leave", date: "2026-10-01" });
    await expect(
      store.addEntry(T, { ...base, type: "leave", date: "2026-10-01" }),
    ).rejects.toMatchObject({ code: 11000 });
    await store.addEntry(T, {
      ...base,
      type: "missed_punch_ok",
      date: "2026-10-01",
    }); // other type: fine
    await store.addEntry(T, {
      ...base,
      type: "advance",
      amountPaise: 100,
      note: "abc",
    });
    await store.addEntry(T, {
      ...base,
      type: "advance",
      amountPaise: 100,
      note: "abc",
    });
    expect(await store.listEntries(T, "2026-10")).toHaveLength(4);
    expect(await store.listEntries("other", "2026-10")).toHaveLength(0);
  });
  it("finds the leave lines of a run of months, finds and deletes a line", async (ctx) => {
    if (!canRun) return ctx.skip();
    const e = new mongoose.Types.ObjectId();
    await store.addEntry(T, {
      employeeId: e,
      month: "2026-05",
      type: "leave",
      date: "2026-05-04",
    });
    const mid = await store.addEntry(T, {
      employeeId: e,
      month: "2026-06",
      type: "extra",
      amountPaise: 5,
      note: "abc",
    });
    const leave = await store.listLeaveBetween(T, "2026-04", "2026-09");
    expect(
      leave.filter((l) => String(l.employeeId) === String(e)),
    ).toHaveLength(1);
    expect(await store.findEntry(T, "not-an-id")).toBeNull();
    expect((await store.findEntry(T, String(mid._id))).type).toBe("extra");
    await store.deleteEntry(T, String(mid._id));
    expect(await store.findEntry(T, String(mid._id))).toBeNull();
  });
  it("keeps one CL opening per employee and session, and changing it replaces it", async (ctx) => {
    if (!canRun) return ctx.skip();
    const e = new mongoose.Types.ObjectId();
    await store.setClOpening(T, e, "2026-27", { openingDays: 2 });
    await store.setClOpening(T, e, "2026-27", { openingDays: 5 });
    const rows = (await store.listClOpenings(T, "2026-27")).filter(
      (o) => String(o.employeeId) === String(e),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].openingDays).toBe(5);
  });
  it("one final run per month; reopening keeps it as history and allows a new one; attendance lock toggles", async (ctx) => {
    if (!canRun) return ctx.skip();
    const run = (n) => ({
      month: "2026-12",
      status: "final",
      finalizedAt: new Date(),
      rows: [{ n }],
      totals: { netPaise: n },
    });
    await store.createRun(T, run(1));
    await expect(store.createRun(T, run(2))).rejects.toMatchObject({
      code: 11000,
    });
    expect((await store.findFinalRun(T, "2026-12")).totals.netPaise).toBe(1);
    await store.markReopened(T, "2026-12", {
      reopenedAt: new Date(),
      reopenReason: "Fix",
    });
    expect(await store.findFinalRun(T, "2026-12")).toBeNull();
    await store.createRun(T, run(3));
    expect((await store.findFinalRun(T, "2026-12")).totals.netPaise).toBe(3);
    expect(
      await mongoose.connection
        .collection("payrollruns")
        .countDocuments({ month: "2026-12" }),
    ).toBe(2);
    expect(await store.findFinalRun("other", "2026-12")).toBeNull();
    const emp = {
      employeeId: new mongoose.Types.ObjectId(),
      empCode: "1",
      name: "A",
      group: "teaching",
      header: {},
      days: [],
    };
    await store.saveAttendance(T, "2027-01", {
      fileHash: "a",
      employees: [emp],
    });
    await store.setFinalized(T, "2027-01", new Date());
    expect((await store.getAttendance(T, "2027-01")).finalizedAt).toBeTruthy();
    await store.setFinalized(T, "2027-01", null);
    expect((await store.getAttendance(T, "2027-01")).finalizedAt).toBeNull();
  });
});
