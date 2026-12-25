import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { loadEnv } from "../config/env.js";
import { createLogger } from "../utils/logger.js";
import { makeFakeAdvanceStore } from "../services/fakeAdvanceStore.js";

const T = "tvsm";
const env = loadEnv({
  MONGODB_URI: "mongodb://unused",
  NODE_ENV: "test",
  DEFAULT_TENANT_ID: T,
});
const EMP_A = "aaaaaaaaaaaaaaaaaaaaaaaa"; // class teacher of 5th A
const EMP_B = "bbbbbbbbbbbbbbbbbbbbbbbb"; // not class teacher of anything
const EMP_C = "cccccccccccccccccccccccc"; // has left
const mk = (id, role, extra = {}) => ({ _id: id, firebaseUid: id, email: `${id}@x.com`, name: id, role, tenantId: T, isActive: true, ...extra }); // prettier-ignore
const users = {
  teacherA: mk("teacherA", "teacher", { employeeId: EMP_A }),
  teacherB: mk("teacherB", "teacher", { employeeId: EMP_B }),
  teacherC: mk("teacherC", "teacher", { employeeId: EMP_C }),
  teacherNoLink: mk("teacherNoLink", "teacher"),
  admin: mk("admin", "admin"),
  principal: mk("principal", "principal"),
  cashier: mk("cashier", "cashier"),
};
const as = (t) => ({ Authorization: `Bearer ${t}` });
const id = (n) => `${String(n).padStart(24, "0")}`;
const stu = (n, o = {}) => ({ _id: id(n), admissionNo: String(n), name: `Kid ${n}`, nameLower: `kid ${n}`, classKey: "5", section: "A", status: "active", dateOfBirth: "2015-01-01", caste: "X", aadhaar: "123412341234", ...o }); // prettier-ignore
let students;
let charges;
let audit;
let app;
const inScope = (s, sc) => !sc || (s.classKey === sc.classKey && (s.section || "") === (sc.section || "")); // prettier-ignore

const chg = (cid, n, head, amountPaise) => ({ _id: cid, studentId: id(n), head, period: "Jun", dueDate: "2026-06-10", amountPaise }); // prettier-ignore
beforeEach(() => {
  charges = [
    chg("c1", 1, "tuition", 100000),
    chg("c2", 1, "transport", 20000),
    chg("c3", 2, "tuition", 100000),
    chg("c4", 3, "tuition", 777700), // another section
    chg("c5", 4, "tuition", 888800), // another class
  ];
  audit = [];
  students = [stu(1), stu(2), stu(3, { section: "B" }), stu(4, { classKey: "6" }), stu(5, { status: "inactive" })]; // prettier-ignore
  app = createApp(env, createLogger("silent"), {
    verifyToken: async (t) => ({ uid: t, role: users[t].role, tenantId: T }),
    sessionStore: { isClosed: async () => false },
    userStore: { findByFirebaseUid: async (_t, uid) => users[uid], touchLogin: async () => {} }, // prettier-ignore
    auditStore: { append: async (e) => audit.push(e) },
    employeeStore: {
      findById: async (_t, eid) => ({ [EMP_A]: { status: "active", group: "teaching" }, [EMP_B]: { status: "active", group: "teaching" }, [EMP_C]: { status: "left", group: "teaching" } })[eid] ?? null, // prettier-ignore
    },
    classTeacherStore: {
      forEmployee: async (_t, eid) => (eid === EMP_A || eid === EMP_C ? { classKey: "5", section: "A" } : null), // prettier-ignore
    },
    classSetupStore: { get: async () => null },
    studentStore: {
      list: async ({
        scope,
        status = "active",
        q,
        page = 1,
        pageSize = 50,
      }) => {
        const all = students.filter((s) => inScope(s, scope));
        const rows = all.filter((s) => s.status === status && (!q || s.name.toLowerCase().includes(q.toLowerCase()))); // prettier-ignore
        return { rows: rows.slice((page - 1) * pageSize, page * pageSize), total: rows.length, counts: { active: all.filter((s) => s.status === "active").length, inactive: 0, total: all.length }, sections: [] }; // prettier-ignore
      },
      findById: async (_t, sid, scope) => students.find((s) => s._id === sid && inScope(s, scope)) ?? null, // prettier-ignore
      update: async (_t, sid, data) => {
        const s = students.find((x) => x._id === sid);
        Object.assign(s, data);
        return s;
      },
    },
    feeStore: { get: async () => null },
    chargeStore: { listForStudent: async (_t, sid) => charges.filter((c) => c.studentId === sid) }, // prettier-ignore
    receiptStore: { listForStudent: async (_t, sid) => (sid === id(1) ? [{ lines: [{ chargeId: "c1", amountPaise: 40000 }] }] : []) }, // prettier-ignore
    advanceStore: makeFakeAdvanceStore(),
  });
});
const get = (who, url) => request(app).get(url).set(as(who));
const patch = (who, sid, body) => request(app).patch(`/api/teacher/students/${sid}`).set(as(who)).send(body); // prettier-ignore

describe("Teacher class-wide fee list", () => {
  it("shows billed, paid and due head by head for own class only, with class totals", async () => {
    const r = await get("teacherA", "/api/teacher/fees?fy=2026-27");
    expect(r.status).toBe(200);
    expect(r.body.rows.map((x) => x.admissionNo)).toEqual(["1", "2"]);
    expect(r.body.rows[0]).toMatchObject({ billed: 120000, paid: 40000, due: 80000 });
    expect(r.body.rows[0].heads).toEqual([
      { head: "tuition", label: "Tuition Fees", billed: 100000, paid: 40000, due: 60000 },
      { head: "transport", label: "Transport Fees", billed: 20000, paid: 0, due: 20000 },
    ]);
    expect(r.body.classTotals).toEqual({ billed: 220000, paid: 40000, due: 180000 });
    expect(r.body.total).toBe(2);
    // nothing of the other section or class leaks, not even in the totals
    expect(JSON.stringify(r.body)).not.toMatch(/777700|888800|Kid 3|Kid 4|Kid 5/);
  }); // prettier-ignore
  it("search narrows the rows but not the class totals; paging works", async () => {
    const r = await get("teacherA", "/api/teacher/fees?fy=2026-27&q=kid 2");
    expect(r.body.rows.map((x) => x.admissionNo)).toEqual(["2"]);
    expect(r.body.total).toBe(1);
    expect(r.body.classTotals.billed).toBe(220000);
    const p2 = await get("teacherA", "/api/teacher/fees?fy=2026-27&page=2&pageSize=1");
    expect(p2.body.rows.map((x) => x.admissionNo)).toEqual(["2"]);
  }); // prettier-ignore
  it("a class or section in the query changes nothing", async () => {
    const r = await get("teacherA", "/api/teacher/fees?fy=2026-27&classKey=6&section=B");
    expect(r.body.rows.map((x) => x.admissionNo)).toEqual(["1", "2"]);
  }); // prettier-ignore
  it("a Teacher with no class, a leaver, or no staff link gets an empty list", async () => {
    for (const who of ["teacherB", "teacherC", "teacherNoLink"]) {
      const r = await get(who, "/api/teacher/fees?fy=2026-27");
      expect(r.status, who).toBe(200);
      expect(r.body.rows, who).toEqual([]);
      expect(r.body.classTotals, who).toEqual({ billed: 0, paid: 0, due: 0 });
    }
  }); // prettier-ignore
  it("every other role is refused, and a bad year is a 400", async () => {
    for (const who of ["admin", "principal", "cashier"])
      expect((await get(who, "/api/teacher/fees")).status, who).toBe(403);
    expect((await request(app).get("/api/teacher/fees")).status).toBe(401);
    expect((await get("teacherA", "/api/teacher/fees?fy=26")).status).toBe(400);
  });
});

describe("Teacher own-class routes", () => {
  it("lists only own class and section, active first, with a small student shape", async () => {
    const r = await get("teacherA", "/api/teacher/students");
    expect(r.status).toBe(200);
    expect(r.body.rows.map((s) => s.admissionNo)).toEqual(["1", "2"]);
    const row = r.body.rows[0];
    expect(row.dateOfBirth).toBeUndefined();
    expect(row.aadhaar).toBeUndefined();
    expect(row.caste).toBeUndefined();
  });
  it("a class or section asked for in the query changes nothing: the class comes from the server", async () => {
    const r = await get(
      "teacherA",
      "/api/teacher/students?classKey=6th&section=B",
    );
    expect(r.body.rows.map((s) => s.admissionNo)).toEqual(["1", "2"]);
  });
  it("another class's student is 404, same as one that does not exist", async () => {
    for (const n of [3, 4]) {
      expect(
        (await get("teacherA", `/api/teacher/students/${id(n)}`)).status,
      ).toBe(404);
      expect(
        (await get("teacherA", `/api/teacher/students/${id(n)}/fees`)).status,
      ).toBe(404);
      expect((await patch("teacherA", id(n), { name: "X" })).status).toBe(404);
    }
    expect(
      (await get("teacherA", `/api/teacher/students/${id(99)}`)).status,
    ).toBe(404);
    expect(
      (await get("teacherA", "/api/teacher/students/not-an-id")).status,
    ).toBe(404);
    expect(students[2].name).toBe("Kid 3");
  });
  it("a Teacher with no class, no staff link, or a staff record that has left sees nothing", async () => {
    for (const who of ["teacherB", "teacherC", "teacherNoLink"]) {
      const l = await get(who, "/api/teacher/students");
      expect(l.status).toBe(200);
      expect(l.body.rows).toEqual([]);
      expect((await get(who, `/api/teacher/students/${id(1)}`)).status).toBe(
        404,
      );
      expect((await patch(who, id(1), { name: "X" })).status).toBe(404);
      expect((await get(who, "/api/teacher/class")).body).toEqual({
        assigned: false,
      });
    }
  });
  it("shows the class and the count", async () => {
    const r = await get("teacherA", "/api/teacher/class");
    expect(r.body).toMatchObject({ assigned: true, classKey: "5", section: "A", activeStudents: 2 }); // prettier-ignore
  });
  it("edits only the five allowed fields, audited by field name and no values", async () => {
    const r = await patch("teacherA", id(1), { name: "New Name", contactNo: "9876543210", address: "Nepanagar" }); // prettier-ignore
    expect(r.status).toBe(200);
    expect(students[0].name).toBe("New Name");
    expect(audit).toHaveLength(1);
    expect(audit[0].reason).toBe("Teacher edited: name, contactNo, address");
    expect(JSON.stringify(audit)).not.toMatch(/New Name|9876543210|Nepanagar/);
  });
  it("every locked field is refused with a clear 400 and nothing changes", async () => {
    for (const f of [
      "admissionNo",
      "classKey",
      "section",
      "stream",
      "status",
      "inactiveReason",
      "feeStartSession",
      "aadhaar",
      "bankAccount",
      "ifsc",
      "dateOfBirth",
      "isRTE",
    ]) {
      // prettier-ignore
      const r = await patch("teacherA", id(1), { name: "Y", [f]: "x" });
      expect(r.status, f).toBe(400);
      expect(r.body.error.code, f).toBe("FIELD_LOCKED");
    }
    expect(students[0].name).toBe("Kid 1");
    expect(audit).toHaveLength(0);
  });
  it("an empty edit or a bad phone is a 400", async () => {
    expect((await patch("teacherA", id(1), {})).status).toBe(400);
    expect((await patch("teacherA", id(1), { contactNo: "12" })).status).toBe(
      400,
    );
  });
  it("fees of an own-class student are readable", async () => {
    const r = await get(
      "teacherA",
      `/api/teacher/students/${id(1)}/fees?fy=2026-27`,
    );
    expect(r.status).toBe(200);
    expect(r.body.student.admissionNo).toBe("1");
  });
  it("nobody else uses these routes, and the Teacher uses no other student route", async () => {
    for (const who of ["admin", "principal", "cashier"])
      expect((await get(who, "/api/teacher/students")).status).toBe(403);
    expect((await request(app).get("/api/teacher/students")).status).toBe(401);
    for (const url of [
      "/api/students",
      `/api/students/${id(1)}`,
      `/api/students/${id(1)}/ledger?fy=2026-27`,
      "/api/cashbook",
      "/api/receipts",
      "/api/employees",
      "/api/fees-database",
      "/api/transport",
      "/api/search?q=kid",
      "/api/users",
    ])
      // prettier-ignore
      expect((await get("teacherA", url)).status, url).toBe(403);
    expect((await request(app).patch(`/api/students/${id(1)}`).set(as("teacherA")).send({ name: "Z" })).status).toBe(403); // prettier-ignore
  });
});
