import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { makeClassTeacherStore } from "./classTeacherStore.js";
import { makeStudentStore } from "./stores.js";
import { User } from "../models/User.js";

/** Real database: a Teacher's class scope on the student store, and the one-teacher-one-section rules. */
let repl;
try {
  repl = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
} catch (err) {
  if (process.env.CI) throw err; // in CI a missing database must FAIL, never skip quietly
  console.warn("[teacherScope.db.test] no mongod available, DB tests skipped:", err.message); // prettier-ignore
}
const haveDb = repl !== undefined;
beforeAll(async () => {
  if (haveDb) await mongoose.connect(repl.getUri());
});
afterAll(async () => {
  if (haveDb) {
    await mongoose.disconnect();
    await repl.stop();
  }
});

const kid = (n, o = {}) => ({ admissionNo: String(n), name: `Kid ${n}`, classKey: "5", section: "A", status: "active", ...o }); // prettier-ignore
const E1 = new mongoose.Types.ObjectId();
const E2 = new mongoose.Types.ObjectId();

describe.skipIf(!haveDb)("teacher scope (real database)", () => {
  it("the student store returns only the scoped class and section, in the list and by id", async () => {
    const store = makeStudentStore();
    const a1 = await store.create("t1", kid(1));
    const a2 = await store.create("t1", kid(2));
    const b = await store.create("t1", kid(3, { section: "B" }));
    const six = await store.create("t1", kid(4, { classKey: "6" }));
    const none = await store.create(
      "t1",
      kid(5, { classKey: "7", section: undefined }),
    );
    const other = await store.create("t2", kid(1)); // another school, same class
    const scope = { classKey: "5", section: "A" };
    const base = { tenantId: "t1", page: 1, pageSize: 50, sort: "admissionNo", dir: "asc", status: "active" }; // prettier-ignore
    const own = await store.list({ ...base, scope });
    expect(own.rows.map((s) => s.admissionNo)).toEqual(["1", "2"]);
    // a class or section asked for in the filters cannot move the scope to another class
    const wide = await store.list({
      ...base,
      scope,
      classKey: "6",
      section: "B",
    });
    expect(wide.rows.map((s) => s.admissionNo)).toEqual(["1", "2"]); // still only the own class
    expect(await store.findById("t1", a1._id, scope)).not.toBeNull();
    for (const s of [b, six, other]) expect(await store.findById("t1", s._id, scope)).toBeNull(); // prettier-ignore
    expect(await store.findById("t2", a2._id, scope)).toBeNull();
    // a class without sections: scope section "" matches a student with no section
    const noSection = await store.list({
      ...base,
      scope: { classKey: "7", section: "" },
    });
    expect(noSection.rows.map((s) => s.admissionNo)).toEqual(["5"]);
    expect(none._id).toBeDefined();
  });

  it("one section has one class teacher and one staff member has one section", async () => {
    const ct = makeClassTeacherStore();
    await ct.assign({ tenantId: "t1", classKey: "5", section: "A", employeeId: E1, userName: "x" }); // prettier-ignore
    await expect(ct.assign({ tenantId: "t1", classKey: "5", section: "B", employeeId: E1, userName: "x" })).rejects.toMatchObject({ code: "TEACHER_ALREADY_ASSIGNED" }); // prettier-ignore
    // replacing the teacher of a section is allowed, and frees the old one
    await ct.assign({ tenantId: "t1", classKey: "5", section: "A", employeeId: E2, userName: "x" }); // prettier-ignore
    expect((await ct.forEmployee("t1", E2)).section).toBe("A");
    expect(await ct.forEmployee("t1", E1)).toBeNull();
    await ct.assign({ tenantId: "t1", classKey: "5", section: "B", employeeId: E1, userName: "x" }); // prettier-ignore
    // the same staff id in another school is a different person
    await ct.assign({ tenantId: "t2", classKey: "5", section: "A", employeeId: E1, userName: "x" }); // prettier-ignore
    expect(
      await ct.clear({ tenantId: "t1", classKey: "5", section: "B" }),
    ).toBe(true);
    expect(
      await ct.clear({ tenantId: "t1", classKey: "5", section: "B" }),
    ).toBe(false);
  });

  it("two logins cannot share one staff record, and many logins may have no staff link", async () => {
    await User.init();
    const mk = (n, extra = {}) => User.create({ tenantId: "t1", firebaseUid: `u${n}`, email: `u${n}@x.com`, name: `U${n}`, role: "teacher", ...extra }); // prettier-ignore
    await mk(1, { employeeId: E1 });
    await expect(mk(2, { employeeId: E1 })).rejects.toMatchObject({
      code: 11000,
    });
    await mk(3);
    await mk(4);
  });
});
