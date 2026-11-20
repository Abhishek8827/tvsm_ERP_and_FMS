import { afterAll, beforeAll, describe, expect, it } from "vitest";
import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import { makePayrollStore } from "./payrollStore.js";

let rs, store, canRun = true; // prettier-ignore
beforeAll(async () => {
  try {
    rs = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await mongoose.connect(rs.getUri());
    store = makePayrollStore();
  } catch {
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
    await store.saveSettings(T, "2026-09", { timings: timings("08:00"), holidays: [] });
    await store.saveSettings(T, "2026-10", { timings: timings(), holidays: [{ date: "2026-10-02", name: "G" }] });
    await store.saveSettings(T, "2026-10", { timings: timings("08:10"), holidays: [] });
    expect((await store.getSettings(T, "2026-10")).timings.teaching.reportTime).toBe("08:10");
    expect((await store.latestSettingsBefore(T, "2026-10")).month).toBe("2026-09");
    expect(await store.latestSettingsBefore(T, "2026-09")).toBeNull();
    expect(await store.getSettings("other", "2026-10")).toBeNull();
  });
  it("keeps one attendance per month; a new upload replaces it", async (ctx) => {
    if (!canRun) return ctx.skip();
    const emp = { employeeId: new mongoose.Types.ObjectId(), empCode: "1", name: "A", group: "teaching", header: {}, days: [{ day: 1, in: "07:45", out: "14:30", status: "P" }] }; // prettier-ignore
    await store.saveAttendance(T, "2026-10", { fileHash: "a", employees: [emp] });
    await store.saveAttendance(T, "2026-10", { fileHash: "b", employees: [emp, emp] });
    const doc = await store.getAttendance(T, "2026-10");
    expect(doc.fileHash).toBe("b");
    expect(doc.employees).toHaveLength(2);
    expect(await mongoose.connection.collection("payrollattendances").countDocuments({ month: "2026-10" })).toBe(1);
  });
});
