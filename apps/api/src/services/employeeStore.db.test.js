import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Employee } from "../models/Employee.js";
import { EmployeeSalary } from "../models/EmployeeSalary.js";
import { makeEmployeeStore } from "./employeeStore.js";

/**
 * Real-database test of Employee Management: the employee and the first salary line are saved
 * together or not at all, e-Time code is unique per school, salary lines are insert-only, and
 * one school never sees another's staff. Skipped, loudly, where no mongod exists.
 */
let repl;
try {
  repl = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
} catch (err) {
  if (process.env.CI) throw err; // in CI a missing database must FAIL, never skip quietly
  console.warn(
    "[employeeStore.db.test] no mongod available, DB tests skipped:",
    err.message,
  );
}
const haveDb = repl !== undefined;
const store = makeEmployeeStore();
const T = "tvsm";
const person = (o = {}) => ({
  empCode: "101",
  name: "Sunita Verma",
  joiningDate: new Date("2024-07-01"),
  designation: "PRT",
  group: "teaching",
  ...o,
});
const line = (o = {}) => ({ fromMonth: "2024-07", grossPaise: 2500000, ...o });

describe.skipIf(!haveDb)("employees on a real database", () => {
  beforeAll(async () => {
    await mongoose.connect(repl.getUri(), { dbName: "emp_test" });
    await Employee.init();
    await EmployeeSalary.init();
  });
  afterAll(async () => {
    await mongoose.disconnect();
    await repl.stop();
  });

  it("creates the employee and the first salary line together", async () => {
    const e = await store.create(T, person(), line());
    expect(e.nameLower).toBe("sunita verma");
    const rows = await store.listSalary(T, e._id);
    expect(rows).toHaveLength(1);
    expect(rows[0].grossPaise).toBe(2500000);
  });

  it("a duplicate e-Time code fails and leaves no stray salary line", async () => {
    const before = await EmployeeSalary.countDocuments({ tenantId: T });
    await expect(
      store.create(T, person({ name: "Other" }), line()),
    ).rejects.toMatchObject({
      code: 11000,
    });
    expect(await EmployeeSalary.countDocuments({ tenantId: T })).toBe(before);
  });

  it("the same code is allowed in another school, and tenants do not see each other", async () => {
    await store.create("other", person(), line());
    const mine = await store.list({
      tenantId: T,
      page: 1,
      pageSize: 50,
      sort: "name",
    });
    expect(mine.rows.every((r) => r.tenantId === T)).toBe(true);
    expect(await store.findById("other", mine.rows[0]._id)).toBeNull();
  });

  it("a salary line cannot be edited or deleted, and one month holds one line", async () => {
    const e = await store.create(
      T,
      person({ empCode: "102", name: "B" }),
      line(),
    );
    await store.addSalary(
      T,
      e._id,
      line({ fromMonth: "2026-07", grossPaise: 2800000 }),
    );
    await expect(
      store.addSalary(T, e._id, line({ fromMonth: "2026-07", grossPaise: 1 })),
    ).rejects.toMatchObject({ code: 11000 });
    await expect(
      EmployeeSalary.updateOne(
        { tenantId: T, employeeId: e._id },
        { grossPaise: 1 },
      ),
    ).rejects.toThrow(/immutable/);
    await expect(
      EmployeeSalary.deleteMany({ tenantId: T, employeeId: e._id }),
    ).rejects.toThrow(/immutable/);
    const rows = await store.listSalary(T, e._id);
    expect(rows.map((r) => r.fromMonth)).toEqual(["2026-07", "2024-07"]);
  });

  it("a salary of zero, a fraction or a bad month is refused by the model", async () => {
    const id = new mongoose.Types.ObjectId();
    for (const bad of [
      { grossPaise: 0 },
      { grossPaise: 10.5 },
      { fromMonth: "2026-13" },
    ])
      await expect(store.addSalary(T, id, line(bad))).rejects.toThrow();
  });

  it("search, group and status filters work, with counts", async () => {
    const e = await store.create(
      T,
      person({ empCode: "103", name: "Ramesh Jain", group: "admin" }),
      line(),
    );
    await store.update(T, e._id, {
      status: "left",
      leftAt: new Date(),
      leftReason: "resigned",
    });
    const found = await store.list({
      tenantId: T,
      page: 1,
      pageSize: 50,
      q: "ramesh",
      sort: "name",
    });
    expect(found.rows.map((r) => r.empCode)).toEqual(["103"]);
    const left = await store.list({
      tenantId: T,
      page: 1,
      pageSize: 50,
      status: "left",
      sort: "name",
    });
    expect(left.rows).toHaveLength(1);
    expect(left.counts.left).toBe(1);
    const byCode = await store.list({
      tenantId: T,
      page: 1,
      pageSize: 50,
      q: "101",
      sort: "name",
    });
    expect(byCode.rows.map((r) => r.empCode)).toEqual(["101"]);
  });
});
