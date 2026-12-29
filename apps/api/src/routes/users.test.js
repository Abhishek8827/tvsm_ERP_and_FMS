import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { loadEnv } from "../config/env.js";
import { createLogger } from "../utils/logger.js";

const TENANT = "tvsm";
const env = loadEnv({
  MONGODB_URI: "mongodb://unused",
  NODE_ENV: "test",
  DEFAULT_TENANT_ID: TENANT,
});
const mk = (id, role, extra = {}) => ({
  _id: id,
  firebaseUid: id,
  email: `${id}@x.com`,
  name: id,
  role,
  tenantId: TENANT,
  isActive: true,
  ...extra,
});

const E1 = "1".repeat(24); // active teaching staff
const E2 = "2".repeat(24); // active teaching staff
const E_LEFT = "3".repeat(24);
const E_ADMIN_STAFF = "4".repeat(24); // active, but not teaching staff
const EMPLOYEES = {
  [E1]: { status: "active", group: "teaching" },
  [E2]: { status: "active", group: "teaching" },
  [E_LEFT]: { status: "left", group: "teaching" },
  [E_ADMIN_STAFF]: { status: "active", group: "admin" },
};
let db;
let fbCalls;
let audit;
let app;
let history;
let claimsOf = {};
let failRemove = false; // makes the database delete fail, to test a delete that stops half-way
let fbGone = false; // the Firebase account is already gone
beforeEach(() => {
  failRemove = false;
  fbGone = false;
  db = [
    mk("admin", "admin"),
    mk("principal", "principal"),
    mk("cashier", "cashier"),
  ];
  fbCalls = [];
  audit = [];
  history = new Set();
  claimsOf = {};
  const firebaseAuth = {
    createUser: async (d) => {
      fbCalls.push(["createUser", d.email]);
      return { uid: `fb-${d.email}` };
    },
    setCustomUserClaims: async (uid, c) =>
      fbCalls.push(["claims", uid, c.role]),
    updateUser: async (uid, d) =>
      fbCalls.push(["updateUser", uid, Object.keys(d).join(",")]),
    revokeRefreshTokens: async (uid) => fbCalls.push(["revoke", uid]),
    deleteUser: async (uid) => {
      if (fbGone)
        throw Object.assign(new Error("gone"), { code: "auth/user-not-found" });
      fbCalls.push(["deleteUser", uid]);
    },
    getUser: async (uid) => ({
      uid,
      customClaims: claimsOf[uid] ?? {
        role: db.find((u) => u.firebaseUid === uid)?.role,
        tenantId: TENANT,
      },
    }),
  };
  const userStore = {
    findByFirebaseUid: async (_t, uid) =>
      db.find((u) => u.firebaseUid === uid) ?? null,
    touchLogin: async () => {},
    findById: async (_t, id) => db.find((u) => u._id === id) ?? null,
    findByEmail: async (_t, e) => db.find((u) => u.email === e) ?? null,
    findByEmployeeId: async (_t, e) =>
      db.find((u) => u.employeeId === e) ?? null,
    create: async (_t, d) => {
      const u = { ...d, _id: `u${db.length + 1}`, tenantId: TENANT };
      db.push(u);
      return u;
    },
    update: async (_t, id, d) =>
      Object.assign(
        db.find((u) => u._id === id),
        d,
      ),
    countActiveAdmins: async () =>
      db.filter((u) => u.role === "admin" && u.isActive).length,
    list: async () => ({ rows: db, total: db.length }),
    hasHistory: async (_t, id) => history.has(id),
    remove: async (_t, id) => {
      if (failRemove) throw new Error("db down");
      db = db.filter((u) => u._id !== id);
    },
  };
  app = createApp(env, createLogger("silent"), {
    verifyToken: async (t) => ({ uid: t, role: t, tenantId: TENANT }),
    sessionStore: { isClosed: async () => false }, // closed-session guard asks this on every write
    userStore,
    employeeStore: {
      findById: async (_t, id) => EMPLOYEES[id] ?? null,
    },
    firebaseAuth,
    auditStore: { append: async (e) => audit.push(e) },
  });
});
const as = (t) => ({ Authorization: `Bearer ${t}` });
const good = {
  name: "New Cashier",
  email: "new@x.com",
  role: "cashier",
  password: "longenough1",
};

describe("Admin users module", () => {
  it("only the Admin may use it (403 for principal and cashier on every route)", async () => {
    for (const who of ["principal", "cashier"]) {
      expect((await request(app).get("/api/users").set(as(who))).status).toBe(
        403,
      );
      expect(
        (await request(app).post("/api/users").set(as(who)).send(good)).status,
      ).toBe(403);
      expect(
        (await request(app).patch("/api/users/cashier").set(as(who)).send({}))
          .status,
      ).toBe(403);
      expect(
        (
          await request(app)
            .post("/api/users/cashier/reset-password")
            .set(as(who))
            .send({ password: "longenough1" })
        ).status,
      ).toBe(403);
    }
  });

  it("creates a Firebase account with claims AND a database user, and audits without the password", async () => {
    const res = await request(app)
      .post("/api/users")
      .set(as("admin"))
      .send(good);
    expect(res.status).toBe(201);
    expect(res.body).not.toHaveProperty("password");
    expect(fbCalls).toContainEqual(["createUser", "new@x.com"]);
    expect(fbCalls).toContainEqual(["claims", "fb-new@x.com", "cashier"]);
    expect(
      db.some((u) => u.email === "new@x.com" && u.role === "cashier"),
    ).toBe(true);
    expect(JSON.stringify(audit)).not.toContain("longenough1");
  });

  it("rejects a short password and a duplicate email", async () => {
    const short = await request(app)
      .post("/api/users")
      .set(as("admin"))
      .send({ ...good, password: "short" });
    expect(short.status).toBe(400);
    const dup = await request(app)
      .post("/api/users")
      .set(as("admin"))
      .send({ ...good, email: "cashier@x.com" });
    expect(dup.status).toBe(409);
  });

  it("password length depends on the role: Cashier, Admin and Principal all 8", async () => {
    const make = (role, password, email) =>
      request(app)
        .post("/api/users")
        .set(as("admin"))
        .send({ ...good, role, password, email });
    expect((await make("cashier", "abcdefg", "c1@x.com")).status).toBe(400);
    expect((await make("cashier", "abcdefgh", "c2@x.com")).status).toBe(201);
    const short = await make("admin", "abcdefg", "a1@x.com");
    expect(short.status).toBe(400);
    expect(short.body.error.fields.password).toMatch(/8/);
    expect((await make("principal", "abcdefg", "p1@x.com")).status).toBe(400);
    expect((await make("principal", "abcdefgh", "p2@x.com")).status).toBe(201);
  });

  it("reset uses the target person's role for the length", async () => {
    const res = await request(app)
      .post("/api/users/cashier/reset-password")
      .set(as("admin"))
      .send({ password: "abcdefgh" });
    expect(res.status).toBe(200);
    const bad = await request(app)
      .post("/api/users/cashier/reset-password")
      .set(as("admin"))
      .send({ password: "abcdefg" });
    expect(bad.status).toBe(400);
  });

  it("reset password updates Firebase, ends old sessions, never echoes or audits it", async () => {
    const res = await request(app)
      .post("/api/users/cashier/reset-password")
      .set(as("admin"))
      .send({ password: "brandnewpass1" });
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body)).not.toContain("brandnewpass1");
    expect(fbCalls).toContainEqual(["updateUser", "cashier", "password"]);
    expect(fbCalls).toContainEqual(["revoke", "cashier"]);
    expect(JSON.stringify(audit)).not.toContain("brandnewpass1");
    expect(audit.some((a) => a.entity === "user_password")).toBe(true);
  });

  it("refuses an email in an edit: the sign-in email never changes", async () => {
    const r = await request(app)
      .patch("/api/users/cashier")
      .set(as("admin"))
      .send({ email: "other@x.com" });
    expect(r.status).toBe(400);
    expect(fbCalls.some((c) => c[0] === "updateUser" && c[2] === "email")).toBe(
      false,
    );
  });

  it("change role and deactivate update claims, disable sign-in and revoke sessions", async () => {
    const role = await request(app)
      .patch("/api/users/cashier")
      .set(as("admin"))
      .send({ role: "principal" });
    expect(role.body.role).toBe("principal");
    expect(fbCalls).toContainEqual(["claims", "cashier", "principal"]);
    expect(fbCalls).toContainEqual(["revoke", "cashier"]);
    const off = await request(app)
      .patch("/api/users/cashier")
      .set(as("admin"))
      .send({ isActive: false });
    expect(off.body.isActive).toBe(false);
    expect(fbCalls).toContainEqual(["updateUser", "cashier", "disabled"]);
  });

  it("an Admin cannot lock themselves out, and the last Admin cannot be removed", async () => {
    const self = await request(app)
      .patch("/api/users/admin")
      .set(as("admin"))
      .send({ isActive: false });
    expect(self.status).toBe(409);
    expect(self.body.error.code).toBe("SELF_LOCKOUT");
    db.push(mk("admin2", "admin"));
    // another admin demotes the only OTHER admin -> allowed while 2 exist
    const ok = await request(app)
      .patch("/api/users/admin2")
      .set(as("admin"))
      .send({ role: "cashier" });
    expect(ok.status).toBe(200);
    // now only one admin is left; a second admin session demoting them must be refused
    db.push(mk("admin3", "admin", { isActive: false }));
    const last = await request(app)
      .patch("/api/users/admin")
      .set(as("admin"))
      .send({ role: "cashier" });
    expect(last.status).toBe(409);
  });

  it("delete: only the Admin; a clean account goes from Firebase and the database, and is audited", async () => {
    for (const who of ["principal", "cashier"])
      expect(
        (await request(app).delete("/api/users/cashier").set(as(who))).status,
      ).toBe(403);
    const ok = await request(app).delete("/api/users/cashier").set(as("admin"));
    expect(ok.status).toBe(200);
    expect(db.some((u) => u._id === "cashier")).toBe(false);
    expect(fbCalls).toContainEqual(["deleteUser", "cashier"]);
    expect(
      audit.some((a) => a.action === "delete" && a.entity === "user"),
    ).toBe(true);
    expect(
      (await request(app).delete("/api/users/cashier").set(as("admin"))).status,
    ).toBe(404);
  });
  it("delete is refused for yourself and for anyone who already worked in the system", async () => {
    const self = await request(app).delete("/api/users/admin").set(as("admin"));
    expect(self.status).toBe(409);
    expect(self.body.error.code).toBe("SELF_DELETE");
    history.add("cashier");
    const used = await request(app)
      .delete("/api/users/cashier")
      .set(as("admin"));
    expect(used.status).toBe(409);
    expect(used.body.error.code).toBe("HAS_HISTORY");
    expect(db.some((u) => u._id === "cashier")).toBe(true);
    expect(fbCalls.some((c) => c[0] === "deleteUser")).toBe(false);
  });
  it("a delete that stops half-way leaves the person switched off, and Delete can be repeated", async () => {
    failRemove = true;
    const first = await request(app)
      .delete("/api/users/cashier")
      .set(as("admin"));
    expect(first.status).toBe(500);
    expect(first.body.error.code).toBe("PARTIAL_DELETE");
    expect(db.find((u) => u._id === "cashier").isActive).toBe(false); // cannot sign in
    expect(fbCalls).toContainEqual(["deleteUser", "cashier"]); // the login is already gone
    failRemove = false;
    fbGone = true; // Firebase now says "not found": that is fine, finish the job
    const second = await request(app)
      .delete("/api/users/cashier")
      .set(as("admin"));
    expect(second.status).toBe(200);
    expect(db.some((u) => u._id === "cashier")).toBe(false);
  });

  it("a Teacher login must be linked to active teaching staff; the link is saved and returned", async () => {
    const teacher = {
      ...good,
      email: "t@x.com",
      role: "teacher",
      name: "Teacher One",
    };
    const none = await request(app)
      .post("/api/users")
      .set(as("admin"))
      .send(teacher);
    expect(none.status).toBe(400);
    for (const bad of [E_LEFT, E_ADMIN_STAFF, "9".repeat(24)]) {
      const r = await request(app).post("/api/users").set(as("admin")).send({ ...teacher, employeeId: bad }); // prettier-ignore
      expect(r.status, bad).toBe(400);
    }
    expect(fbCalls).toEqual([]); // nothing was made in Firebase for a refused teacher
    const ok = await request(app).post("/api/users").set(as("admin")).send({ ...teacher, employeeId: E1 }); // prettier-ignore
    expect(ok.status).toBe(201);
    expect(ok.body.employeeId).toBe(E1);
    expect(fbCalls).toContainEqual(["claims", "fb-t@x.com", "teacher"]);
  });
  it("one staff record, one login; a non-Teacher cannot carry a staff link", async () => {
    const teacher = {
      ...good,
      email: "t@x.com",
      role: "teacher",
      employeeId: E1,
    };
    await request(app).post("/api/users").set(as("admin")).send(teacher);
    const again = await request(app).post("/api/users").set(as("admin")).send({ ...teacher, email: "t2@x.com" }); // prettier-ignore
    expect(again.status).toBe(409);
    const cashier = await request(app).post("/api/users").set(as("admin")).send({ ...good, email: "c2@x.com", employeeId: E2 }); // prettier-ignore
    expect(cashier.status).toBe(400);
  });
  it("changing a person to Teacher needs a staff link, and leaving Teacher removes it", async () => {
    const need = await request(app).patch("/api/users/cashier").set(as("admin")).send({ role: "teacher" }); // prettier-ignore
    expect(need.status).toBe(400);
    const to = await request(app).patch("/api/users/cashier").set(as("admin")).send({ role: "teacher", employeeId: E2 }); // prettier-ignore
    expect(to.status).toBe(200);
    expect(to.body.employeeId).toBe(E2);
    const back = await request(app).patch("/api/users/cashier").set(as("admin")).send({ role: "cashier" }); // prettier-ignore
    expect(back.body.employeeId).toBeNull();
    expect(db.find((u) => u._id === "cashier").employeeId ?? null).toBeNull();
  });
});
