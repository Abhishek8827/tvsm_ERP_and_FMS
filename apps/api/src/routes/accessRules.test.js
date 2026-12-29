import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { loadEnv } from "../config/env.js";
import { createLogger } from "../utils/logger.js";

const T = "tvsm";
const env = loadEnv({
  MONGODB_URI: "mongodb://unused",
  NODE_ENV: "test",
  DEFAULT_TENANT_ID: T,
});
const mk = (id, role) => ({ _id: id, firebaseUid: id, email: `${id}@x.com`, name: id, role, tenantId: T, isActive: true }); // prettier-ignore
const users = Object.fromEntries(
  ["admin", "principal", "cashier", "accountant", "teacher"].map((r) => [
    r,
    mk(r, r),
  ]),
);
const as = (t) => ({ Authorization: `Bearer ${t}` });

let on; // the school's switches
let audit;
let app;
beforeEach(() => {
  on = [];
  audit = [];
  app = createApp(env, createLogger("silent"), {
    verifyToken: async (t) => ({ uid: t, role: t, tenantId: T }),
    sessionStore: { isClosed: async () => false },
    userStore: { findByFirebaseUid: async (_t, uid) => users[uid], touchLogin: async () => {} }, // prettier-ignore
    auditStore: { append: async (e) => audit.push(e) },
    studentStore: {
      findById: async (_t, id) =>
        id === "s2" ? { _id: "s2", status: "active" } : null, // s1: not found, s2: an active student
    },
    employeeStore: { findById: async () => null },
    accessStore: {
      enabledKeys: async () => [...on],
      setEnabled: async ({ key, on: v }) => {
        on = v ? [...new Set([...on, key])] : on.filter((k) => k !== key);
        return on;
      },
    },
  });
});
const put = (who, key, body) => request(app).put(`/api/access-rules/${key}`).set(as(who)).send(body); // prettier-ignore
const patchStudent = (who) => request(app).patch("/api/students/s1").set(as(who)).send({ name: "A" }); // prettier-ignore

describe("Access control switches", () => {
  it("only the Admin can read or change them", async () => {
    for (const who of ["principal", "cashier", "accountant", "teacher"]) {
      expect((await request(app).get("/api/access-rules").set(as(who))).status).toBe(403); // prettier-ignore
      expect((await put(who, "cashier.student.write", { enabled: true })).status).toBe(403); // prettier-ignore
    }
    expect((await request(app).get("/api/access-rules")).status).toBe(401);
    expect(on).toEqual([]);
  });
  it("lists the rules; a bad key is 404; a bad body is 400", async () => {
    const r = await request(app).get("/api/access-rules").set(as("admin"));
    expect(r.status).toBe(200);
    expect(r.body.rules.map((x) => x.key)).toEqual([
      "cashier.student.write",
      "accountant.employee.write",
      "accountant.transport.manage",
    ]);
    expect(r.body.rules.every((x) => x.enabled === false)).toBe(true);
    expect((await put("admin", "admin.everything", { enabled: true })).status).toBe(404); // prettier-ignore
    expect((await put("admin", "cashier.student.write", { enabled: "yes" })).status).toBe(400); // prettier-ignore
    expect((await put("admin", "cashier.student.write", { enabled: true, role: "admin" })).status).toBe(400); // prettier-ignore
  });
  it("switch on lets the Cashier edit a student; switch off refuses again; it is audited without values", async () => {
    expect((await patchStudent("cashier")).status).toBe(403);
    expect((await put("admin", "cashier.student.write", { enabled: true })).status).toBe(200); // prettier-ignore
    expect((await patchStudent("cashier")).status).toBe(404); // passed the guard
    expect((await put("admin", "cashier.student.write", { enabled: false })).status).toBe(200); // prettier-ignore
    expect((await patchStudent("cashier")).status).toBe(403);
    expect(audit.filter((a) => a.entity === "access_rule")).toHaveLength(2);
    expect(JSON.stringify(audit)).not.toMatch(/"enabled"/);
  });
  it("a switch gives only its own right to its own role", async () => {
    await put("admin", "cashier.student.write", { enabled: true });
    expect((await patchStudent("accountant")).status).toBe(403);
    expect((await patchStudent("principal")).status).toBe(403);
    expect((await patchStudent("teacher")).status).toBe(403);
    // bulk delete is never switchable
    const del = await request(app).post("/api/students/bulk-delete").set(as("cashier")).send({ ids: [] }); // prettier-ignore
    expect(del.status).toBe(403);
  });
  it("the Principal stays refused even if every switch is on", async () => {
    for (const k of [
      "cashier.student.write",
      "accountant.employee.write",
      "accountant.transport.manage",
    ])
      await put("admin", k, { enabled: true });
    expect((await patchStudent("principal")).status).toBe(403);
    expect((await request(app).patch("/api/employees/e1").set(as("principal")).send({})).status).toBe(403); // prettier-ignore
  });
  it("accountant staff edit follows its switch", async () => {
    const edit = () => request(app).patch("/api/employees/e1").set(as("accountant")).send({}); // prettier-ignore
    expect((await edit()).status).toBe(403);
    await put("admin", "accountant.employee.write", { enabled: true });
    expect((await edit()).status).not.toBe(403);
  });
  it("/auth/me tells the browser which switches are on", async () => {
    await put("admin", "cashier.student.write", { enabled: true });
    const me = await request(app).get("/api/auth/me").set(as("cashier"));
    expect(me.body.user.access).toEqual(["cashier.student.write"]);
  });

  it("a Cashier with the student switch on cannot change status or fee start, but may send them back unchanged", async () => {
    await put("admin", "cashier.student.write", { enabled: true });
    const edit = (who, body) => request(app).patch("/api/students/s2").set(as(who)).send(body); // prettier-ignore
    for (const body of [
      { status: "inactive", inactiveReason: "left_with_tc" },
      { feeStartSession: "2027-28" },
    ]) {
      // prettier-ignore
      const r = await edit("cashier", body);
      expect(r.status).toBe(403);
      expect(r.body.error.message).toMatch(/Only the Admin/);
    }
    // the edit form always sends the status; an unchanged one is not a change
    expect((await edit("cashier", { name: "Asha", status: "active" })).status).not.toBe(403); // prettier-ignore
    // the Admin is never stopped by this rule
    expect((await edit("admin", { status: "inactive", inactiveReason: "left_with_tc" })).status).not.toBe(403); // prettier-ignore
  });
});
