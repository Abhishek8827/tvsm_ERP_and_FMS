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
const E1 = "1".repeat(24);
const E_LEFT = "3".repeat(24);
const E_ADMIN = "4".repeat(24);
const EMP = {
  [E1]: { name: "Mrs Rao", status: "active", group: "teaching" },
  [E_LEFT]: { name: "Mr Left", status: "left", group: "teaching" },
  [E_ADMIN]: { name: "Mr Office", status: "active", group: "admin" },
};
const mk = (id, role) => ({ _id: id, firebaseUid: id, email: `${id}@x.com`, name: id, role, tenantId: T, isActive: true }); // prettier-ignore
const users = Object.fromEntries(["admin", "principal", "cashier", "accountant", "teacher"].map((r) => [r, mk(r, r)])); // prettier-ignore
const as = (t) => ({ Authorization: `Bearer ${t}` });
let rows;
let audit;
let app;
beforeEach(() => {
  rows = [];
  audit = [];
  app = createApp(env, createLogger("silent"), {
    verifyToken: async (t) => ({ uid: t, role: t, tenantId: T }),
    sessionStore: { isClosed: async () => false },
    userStore: { findByFirebaseUid: async (_t, uid) => users[uid], touchLogin: async () => {} }, // prettier-ignore
    auditStore: { append: async (e) => audit.push(e) },
    employeeStore: { findById: async (_t, id) => EMP[id] ?? null },
    classSetupStore: {
      get: async () => ({
        classes: [
          { key: "5", enabled: true, sections: ["A", "B"] },
          { key: "7", enabled: false },
        ],
      }), // 6th has no sections // prettier-ignore
    },
    classTeacherStore: {
      list: async () => rows,
      assign: async ({ classKey, section, employeeId }) => {
        rows = rows.filter(
          (r) => !(r.classKey === classKey && r.section === section),
        );
        rows.push({ classKey, section, employeeId });
      },
      clear: async ({ classKey, section }) => {
        const n = rows.length;
        rows = rows.filter(
          (r) => !(r.classKey === classKey && r.section === section),
        );
        return rows.length < n;
      },
    },
  });
});
const put = (who, body) =>
  request(app).put("/api/class-teachers").set(as(who)).send(body);

describe("Class teachers", () => {
  it("only the Admin sets them; the Teacher cannot even read them", async () => {
    for (const who of ["principal", "cashier", "accountant", "teacher"])
      expect((await put(who, { classKey: "5", section: "A", employeeId: E1 })).status).toBe(403); // prettier-ignore
    expect((await request(app).get("/api/class-teachers").set(as("teacher"))).status).toBe(403); // prettier-ignore
    expect(rows).toEqual([]);
  });
  it("sets, lists with the staff name, and removes; each change is audited", async () => {
    expect((await put("admin", { classKey: "5", section: "A", employeeId: E1 })).status).toBe(200); // prettier-ignore
    const list = await request(app)
      .get("/api/class-teachers")
      .set(as("cashier"));
    expect(list.body.rows).toEqual([{ classKey: "5", section: "A", employeeId: E1, employeeName: "Mrs Rao", employeeActive: true }]); // prettier-ignore
    expect((await put("admin", { classKey: "5", section: "A", employeeId: null })).status).toBe(200); // prettier-ignore
    expect(rows).toEqual([]);
    expect(audit.map((a) => a.reason)).toEqual([
      "Class teacher set",
      "Class teacher removed",
    ]);
  });
  it("refuses staff who have left, non-teaching staff, unknown staff, and unknown sections", async () => {
    for (const employeeId of [E_LEFT, E_ADMIN, "9".repeat(24)])
      expect((await put("admin", { classKey: "5", section: "A", employeeId })).status, employeeId).toBe(400); // prettier-ignore
    expect((await put("admin", { classKey: "5", section: "Z", employeeId: E1 })).status).toBe(400); // prettier-ignore
    expect((await put("admin", { classKey: "5", employeeId: E1 })).status).toBe(
      400,
    ); // a class with sections needs one // prettier-ignore
    expect((await put("admin", { classKey: "5", section: "A", employeeId: E1, role: "x" })).status).toBe(400); // prettier-ignore
    expect(
      (await put("admin", { classKey: "7", section: "", employeeId: E1 }))
        .status,
    ).toBe(400); // a class the school does not run // prettier-ignore
    expect(
      (await put("admin", { classKey: "6", section: "A", employeeId: E1 }))
        .status,
    ).toBe(400); // a class without sections // prettier-ignore
    expect(rows).toEqual([]);
    expect((await put("admin", { classKey: "6", section: "", employeeId: E1 })).status).toBe(200); // prettier-ignore
  });
});
