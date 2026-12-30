import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../app.js";
import { loadEnv } from "../config/env.js";
import { createLogger } from "../utils/logger.js";

const TENANT = "tvsm";
const env = loadEnv({
  MONGODB_URI: "mongodb://unused",
  NODE_ENV: "test",
  DEFAULT_TENANT_ID: TENANT,
});
const as = (t) => ({ Authorization: `Bearer ${t}` });

const sharedUid = { v: null };
function build() {
  sharedUid.v = null;
  const users = new Map(); // `${tenantId}:${uid}` -> user
  const addUser = (tenantId, uid, role, extra = {}) =>
    users.set(`${tenantId}:${uid}`, {
      _id: uid,
      firebaseUid: uid,
      email: `${uid}@x.com`,
      name: uid,
      role,
      tenantId,
      isActive: true,
      ...extra,
    });
  addUser(TENANT, "admin", "admin");
  addUser(TENANT, "cashier", "cashier");
  const schools = new Map([
    [
      TENANT,
      {
        tenantId: TENANT,
        schoolId: "572078",
        name: "TVSM",
        status: "active",
        studentCount: 3,
        userCount: 2,
      },
    ],
  ]);
  const profiles = [];
  const audits = [];
  const history = new Set();
  const fbUsers = new Map();
  const claims = {};
  const owner = {
    _id: "o1",
    firebaseUid: "owner",
    email: "owner@x.com",
    name: "Owner",
    isActive: true,
  };
  const owners = new Map([
    ["o1", owner],
    [
      "o2",
      {
        _id: "o2",
        firebaseUid: "owner2",
        email: "second@x.com",
        name: "Second Owner",
        isActive: true,
        lastLoginAt: "T9",
      },
    ],
  ]);
  const platformStore = {
    findOwnerByUid: async (uid) =>
      uid === sharedUid.v
        ? owner
        : ([...owners.values()].find((o) => o.firebaseUid === uid) ?? null),
    listOwners: async () => [...owners.values()],
    findOwnerById: async (id) => owners.get(String(id)) ?? null,
    createOwner: vi.fn(async (d) => {
      const o = { ...d, _id: `o${owners.size + 1}` };
      owners.set(o._id, o);
      return o;
    }),
    updateOwner: vi.fn(async (id, patch) =>
      Object.assign(owners.get(String(id)), patch),
    ),
    deleteOwner: vi.fn(async (id) => owners.delete(String(id))),
    countActiveOwners: async (except) =>
      [...owners.values()].filter(
        (o) => o.isActive && String(o._id) !== String(except),
      ).length,
    schoolUserByUid: async (uid) =>
      [...users.values()].find((u) => u.firebaseUid === uid) ?? null,
    touchOwnerLogin: async () => {},
    schoolStatus: async (t) => schools.get(t)?.status ?? null,
    getSchool: async (t) => schools.get(t) ?? null,
    findBySchoolId: async (id) =>
      [...schools.values()].find((s) => s.schoolId === id) ?? null,
    listSchools: async () => [...schools.values()],
    createSchool: vi.fn(async (d) => {
      const s = { ...d, status: "active", createdAt: "now" };
      schools.set(d.tenantId, s);
      return s;
    }),
    createProfile: vi.fn(async (p) => profiles.push(p)),
    discardNewSchool: vi.fn(async (t, made) => {
      if (made.profile) profiles.splice(0, profiles.length);
      if (made.school) schools.delete(t);
    }),
    setStatus: async (t, { status, reason }) => {
      const s = schools.get(t);
      Object.assign(s, {
        status,
        suspendedReason: status === "suspended" ? reason : undefined,
      });
      return s;
    },
    audit: async (e) => audits.push(e),
    recentAudit: async (_n, t, actions) =>
      audits
        .filter((a) => !t || a.targetTenantId === t)
        .filter((a) => !actions || actions.includes(a.action)),
    lastActivityByUser: async () => ({ cashier: "T2" }),
  };
  const firebaseAuth = {
    createUser: vi.fn(async ({ email }) => {
      if ([...fbUsers.values()].includes(email))
        throw Object.assign(new Error("x"), {
          code: "auth/email-already-exists",
        });
      const uid = `fb-${fbUsers.size + 1}`;
      fbUsers.set(uid, email);
      return { uid };
    }),
    setCustomUserClaims: vi.fn(async (uid, c) => (claims[uid] = c)),
    deleteUser: vi.fn(async (uid) => fbUsers.delete(uid)),
    updateUser: vi.fn(async () => {}),
    revokeRefreshTokens: vi.fn(async () => {}),
    getUser: vi.fn(async (uid) => ({
      uid,
      customClaims: claims[uid] ?? { role: "admin", tenantId: TENANT },
    })),
  };
  const deps = {
    // tokens are "uid" or "uid@tenant"
    verifyToken: async (t) => {
      const [uid, tenantId] = t.split("@");
      if (uid === "owner" || uid === "owner2") return { uid, role: "owner" };
      const role = users.get(`${tenantId ?? TENANT}:${uid}`)?.role ?? "admin";
      return { uid, role, tenantId: tenantId ?? TENANT };
    },
    sessionStore: { isClosed: async () => false },
    userStore: {
      findByFirebaseUid: async (t, uid) => users.get(`${t}:${uid}`),
      findByEmail: async (t, email) =>
        [...users.values()].find((u) => u.tenantId === t && u.email === email),
      create: vi.fn(async (t, d) => {
        users.set(`${t}:${d.firebaseUid}`, {
          ...d,
          _id: d.firebaseUid,
          tenantId: t,
        });
        return users.get(`${t}:${d.firebaseUid}`);
      }),
      touchLogin: async () => {},
      list: async ({ tenantId }) => ({
        rows: [...users.values()].filter((u) => u.tenantId === tenantId),
      }),
      findById: async (t, id) =>
        [...users.values()].find(
          (u) => u.tenantId === t && String(u._id) === String(id),
        ) ?? null,
      update: async (t, id, patch) => {
        const u = [...users.values()].find(
          (x) => x.tenantId === t && String(x._id) === String(id),
        );
        return Object.assign(u, patch);
      },
      countActiveAdmins: async (t) =>
        [...users.values()].filter(
          (u) => u.tenantId === t && u.role === "admin" && u.isActive,
        ).length,
      hasHistory: async (t, id) => history.has(String(id)),
      remove: async (t, id) => {
        for (const [k, u] of users)
          if (u.tenantId === t && String(u._id) === String(id)) users.delete(k);
      },
    },
    auditStore: {
      append: async () => {},
      list: async () => ({
        total: 1,
        rows: [
          {
            at: "T",
            action: "update",
            entity: "fee",
            entityId: "e1",
            oldValue: { amount: 500000 },
            newValue: { amount: 600000 },
            ip: "1.2.3.4",
          },
        ],
      }),
    },
    schoolStore: { get: async () => null },
    platformStore,
    firebaseAuth,
  };
  return {
    app: createApp(env, createLogger("silent"), deps),
    sharedUid,
    owners,
    schools,
    profiles,
    audits,
    fbUsers,
    claims,
    firebaseAuth,
    platformStore,
    deps,
    addUser,
    history,
    users,
  };
}
const newSchool = {
  name: "Sunrise Public School",
  schoolId: "sps123",
  adminName: "Mr Admin",
  adminEmail: "Admin@Sunrise.in",
  password: "Str0ng-pass-1",
};

describe("Owner panel: who may use it", () => {
  it("the Owner sees the schools; school roles get 403; no token gets 401", async () => {
    const { app } = build();
    const ok = await request(app).get("/api/owner/schools").set(as("owner"));
    expect(ok.status).toBe(200);
    expect(ok.body.rows[0]).toMatchObject({
      tenantId: "tvsm",
      schoolId: "572078",
      studentCount: 3,
    });
    for (const who of ["admin", "cashier"])
      expect(
        (await request(app).get("/api/owner/schools").set(as(who))).status,
      ).toBe(403);
    expect((await request(app).get("/api/owner/schools")).status).toBe(401);
  });
  it("the Owner cannot reach any school data: only /api/owner and /api/auth", async () => {
    const { app } = build();
    for (const path of [
      "/api/school",
      "/api/students",
      "/api/users",
      "/api/receipts",
    ])
      expect((await request(app).get(path).set(as("owner"))).status).toBe(403);
    expect(
      (await request(app).get("/api/auth/me").set(as("owner"))).body.user,
    ).toMatchObject({ role: "owner", tenantId: null });
  });
  it("a school Admin cannot be turned into an Owner by a role claim: Owner must exist in the platform list", async () => {
    const { app, deps } = build();
    deps.platformStore.findOwnerByUid = async () => null;
    expect(
      (await request(app).get("/api/owner/schools").set(as("owner"))).status,
    ).toBe(403);
  });
});

describe("Owner panel: create a school", () => {
  it("creates the school, its own profile (not TVSM), the first Admin with the school claim, and audits it without the password", async () => {
    const { app, schools, profiles, claims, audits, deps } = build();
    const r = await request(app)
      .post("/api/owner/schools")
      .set(as("owner"))
      .send(newSchool);
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({
      tenantId: "s-sps123",
      schoolId: "SPS123",
      name: "Sunrise Public School",
      status: "active",
    });
    expect(schools.has("s-sps123")).toBe(true);
    expect(profiles[0]).toMatchObject({
      tenantId: "s-sps123",
      name: "Sunrise Public School",
      affiliationNo: "SPS123",
    });
    expect(claims["fb-1"]).toEqual({ role: "admin", tenantId: "s-sps123" });
    expect(deps.userStore.create).toHaveBeenCalledWith(
      "s-sps123",
      expect.objectContaining({ role: "admin", email: "admin@sunrise.in" }),
    );
    expect(audits[0]).toMatchObject({
      action: "create_school",
      targetTenantId: "s-sps123",
    });
    expect(JSON.stringify(audits)).not.toContain("Str0ng");
    expect(JSON.stringify(r.body)).not.toContain("Str0ng");
  });
  it("the new school Admin works inside the new school only", async () => {
    const { app } = build();
    await request(app)
      .post("/api/owner/schools")
      .set(as("owner"))
      .send(newSchool);
    const me = await request(app).get("/api/auth/me").set(as("fb-1@s-sps123"));
    expect(me.body.user).toMatchObject({ role: "admin", tenantId: "s-sps123" });
    // the same person with TVSM's tenant in the token is not a TVSM user
    expect(
      (await request(app).get("/api/auth/me").set(as("fb-1@tvsm"))).status,
    ).toBe(403);
  });
  it("refuses a School ID or email that already exists, and creates nothing", async () => {
    const { app, schools, fbUsers } = build();
    expect(
      (
        await request(app)
          .post("/api/owner/schools")
          .set(as("owner"))
          .send({ ...newSchool, schoolId: "572078" })
      ).status,
    ).toBe(409);
    expect(fbUsers.size).toBe(0);
    await request(app)
      .post("/api/owner/schools")
      .set(as("owner"))
      .send(newSchool);
    const again = await request(app)
      .post("/api/owner/schools")
      .set(as("owner"))
      .send({ ...newSchool, schoolId: "OTHER1" });
    expect(again.status).toBe(409);
    expect(schools.size).toBe(2);
  });
  it("validates the form and does not leave a sign-in account behind when saving fails", async () => {
    const { app, platformStore, fbUsers, firebaseAuth } = build();
    const bad = await request(app)
      .post("/api/owner/schools")
      .set(as("owner"))
      .send({ ...newSchool, schoolId: "a b", password: "short" });
    expect(bad.status).toBe(400);
    platformStore.createProfile.mockRejectedValueOnce(new Error("db down"));
    const r = await request(app)
      .post("/api/owner/schools")
      .set(as("owner"))
      .send(newSchool);
    expect(r.status).toBe(500);
    expect(firebaseAuth.deleteUser).toHaveBeenCalled();
    expect(fbUsers.size).toBe(0);
    // the school record made before the failure is removed too; the profile never existed
    expect(platformStore.discardNewSchool).toHaveBeenCalledWith("s-sps123", {
      school: true,
      profile: false,
    });
    expect(await platformStore.findBySchoolId(newSchool.schoolId)).toBeNull();
  });
});

describe("Owner panel: switch a school off and on, reset an Admin", () => {
  it("a switched-off school cannot sign in (403 SCHOOL_SUSPENDED) until it is switched on again; reason is required", async () => {
    const { app, audits } = build();
    const patch = (b) =>
      request(app)
        .patch("/api/owner/schools/tvsm/status")
        .set(as("owner"))
        .send(b);
    expect((await patch({ status: "suspended" })).status).toBe(400);
    expect(
      (await patch({ status: "suspended", reason: "Fees not paid" })).status,
    ).toBe(200);
    const blocked = await request(app).get("/api/auth/me").set(as("admin"));
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe("SCHOOL_SUSPENDED");
    expect((await patch({ status: "suspended", reason: "again" })).status).toBe(
      409,
    );
    expect((await patch({ status: "active" })).status).toBe(200);
    expect(
      (await request(app).get("/api/auth/me").set(as("admin"))).status,
    ).toBe(200);
    expect(audits.map((a) => a.action)).toEqual([
      "suspend_school",
      "reactivate_school",
    ]);
  });
  it("only the Owner may switch; an unknown school is 404", async () => {
    const { app } = build();
    expect(
      (
        await request(app)
          .patch("/api/owner/schools/tvsm/status")
          .set(as("admin"))
          .send({ status: "active" })
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .patch("/api/owner/schools/nope/status")
          .set(as("owner"))
          .send({ status: "active" })
      ).status,
    ).toBe(404);
  });
  it("resets one school Admin's password and signs them out; a non-admin account is refused; password is never audited", async () => {
    const { app, firebaseAuth, audits } = build();
    const url = "/api/owner/schools/tvsm/reset-admin";
    const ok = await request(app)
      .post(url)
      .set(as("owner"))
      .send({ email: "admin@x.com", password: "N3w-strong-pass" });
    expect(ok.status).toBe(204);
    expect(firebaseAuth.updateUser).toHaveBeenCalledWith("admin", {
      password: "N3w-strong-pass",
    });
    expect(firebaseAuth.revokeRefreshTokens).toHaveBeenCalledWith("admin");
    expect(
      (
        await request(app)
          .post(url)
          .set(as("owner"))
          .send({ email: "cashier@x.com", password: "N3w-strong-pass" })
      ).status,
    ).toBe(404);
    expect(JSON.stringify(audits)).not.toContain("N3w-strong");
  });
});

describe("School ID at sign-in", () => {
  const me = (app, token, id) => {
    const r = request(app).get("/api/auth/me").set(as(token));
    return id === undefined ? r : r.set("X-School-Id", id);
  };
  it("accepts the school's own School ID (any letter case, spaces trimmed) and refuses another school's or a made-up one", async () => {
    const { app } = build();
    expect((await me(app, "admin", "572078")).status).toBe(200);
    expect((await me(app, "admin", " 572078 ")).status).toBe(200);
    for (const wrong of ["999999", "00001", "SPS123"]) {
      const r = await me(app, "admin", wrong);
      expect(r.status).toBe(403);
      expect(r.body.error.code).toBe("WRONG_LOGIN");
      // the message never says which part was wrong
      expect(r.body.error.message).toMatch(/School ID, email or password/);
    }
  });
  it("a new school's Admin signs in with that school's ID, not TVSM's", async () => {
    const { app } = build();
    await request(app)
      .post("/api/owner/schools")
      .set(as("owner"))
      .send(newSchool);
    expect((await me(app, "fb-1@s-sps123", "SPS123")).status).toBe(200);
    expect((await me(app, "fb-1@s-sps123", "572078")).status).toBe(403);
  });
  it("the Owner signs in with 00001 only; no school can take 00001", async () => {
    const { app } = build();
    expect((await me(app, "owner", "00001")).status).toBe(200);
    expect((await me(app, "owner", "572078")).status).toBe(403);
    const r = await request(app)
      .post("/api/owner/schools")
      .set(as("owner"))
      .send({ ...newSchool, schoolId: "00001" });
    expect(r.status).toBe(400);
  });
  it("a switched-off school is refused with its own message even with the right School ID", async () => {
    const { app } = build();
    await request(app)
      .patch("/api/owner/schools/tvsm/status")
      .set(as("owner"))
      .send({ status: "suspended", reason: "Fees not paid" });
    const r = await me(app, "admin", "572078");
    expect(r.status).toBe(403);
    expect(r.body.error.code).toBe("SCHOOL_SUSPENDED");
  });
});

describe("one email, one account: the Owner and a school login can never share", () => {
  it("refuses to reset a school Admin whose sign-in account is also the Owner's, and changes nothing", async () => {
    const { app, firebaseAuth, sharedUid } = build();
    sharedUid.v = "admin"; // the school Admin's Firebase account is the Owner's account too
    const r = await request(app)
      .post("/api/owner/schools/tvsm/reset-admin")
      .set(as("owner"))
      .send({ email: "admin@x.com", password: "N3w-strong-pass" });
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe("SHARED_ACCOUNT");
    expect(firebaseAuth.updateUser).not.toHaveBeenCalled();
  });
  it("refuses an account whose claims say Owner or another school", async () => {
    const { app, firebaseAuth, claims } = build();
    claims.admin = { role: "owner" };
    expect(
      (
        await request(app)
          .post("/api/owner/schools/tvsm/reset-admin")
          .set(as("owner"))
          .send({ email: "admin@x.com", password: "N3w-strong-pass" })
      ).status,
    ).toBe(409);
    claims.admin = { role: "admin", tenantId: "other-school" };
    expect(
      (
        await request(app)
          .post("/api/owner/schools/tvsm/reset-admin")
          .set(as("owner"))
          .send({ email: "admin@x.com", password: "N3w-strong-pass" })
      ).status,
    ).toBe(409);
    expect(firebaseAuth.updateUser).not.toHaveBeenCalled();
  });
});

describe("Owner panel: one school's people", () => {
  const base = "/api/owner/schools/tvsm/users";
  it("lists the school users with last activity; school roles are refused", async () => {
    const { app } = build();
    const r = await request(app).get(base).set(as("owner"));
    expect(r.status).toBe(200);
    expect(r.body.rows.find((u) => u.id === "cashier").lastActivityAt).toBe(
      "T2",
    );
    expect(r.body.school.tenantId).toBe("tvsm");
    expect((await request(app).get(base).set(as("admin"))).status).toBe(403);
  });
  it("shows what a user did and when, but never the old/new values or the IP", async () => {
    const { app } = build();
    const r = await request(app)
      .get(`${base}/cashier/activity`)
      .set(as("owner"));
    expect(r.status).toBe(200);
    expect(r.body.rows).toEqual([
      { at: "T", action: "update", entity: "fee", entityId: "e1" },
    ]);
    expect(JSON.stringify(r.body)).not.toContain("500000");
  });
  it("adds a user with the school claim and audits it without the password", async () => {
    const { app, claims, audits } = build();
    const r = await request(app).post(base).set(as("owner")).send({
      name: "New Cashier",
      email: "New@x.com",
      role: "cashier",
      password: "Str0ng-pass-1",
    });
    expect(r.status).toBe(201);
    expect(claims["fb-1"]).toEqual({ role: "cashier", tenantId: "tvsm" });
    expect(JSON.stringify(audits)).not.toContain("Str0ng");
    expect(audits.at(-1)).toMatchObject({
      action: "create_user",
      targetTenantId: "tvsm",
    });
  });
  it("rolls back the sign-in account when saving the user fails, and refuses a used email", async () => {
    const { app, deps, firebaseAuth, fbUsers } = build();
    deps.userStore.create = async () => {
      throw new Error("db down");
    };
    const body = {
      name: "New One",
      email: "n@x.com",
      role: "cashier",
      password: "Str0ng-pass-1",
    };
    expect(
      (await request(app).post(base).set(as("owner")).send(body)).status,
    ).toBe(500);
    expect(firebaseAuth.deleteUser).toHaveBeenCalled();
    expect(fbUsers.size).toBe(0);
    fbUsers.set("x", "n@x.com");
    expect(
      (await request(app).post(base).set(as("owner")).send(body)).status,
    ).toBe(409);
  });
  it("edits name/role, switches off with token revoke, and keeps the last Admin", async () => {
    const { app, firebaseAuth } = build();
    const ok = await request(app)
      .patch(`${base}/cashier`)
      .set(as("owner"))
      .send({ name: "Renamed Cashier", isActive: false });
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({
      name: "Renamed Cashier",
      email: "cashier@x.com",
      isActive: false,
    });
    expect(firebaseAuth.updateUser).not.toHaveBeenCalledWith(
      "cashier",
      expect.objectContaining({ email: expect.anything() }),
    );
    expect(firebaseAuth.revokeRefreshTokens).toHaveBeenCalledWith("cashier");
    const last = await request(app)
      .patch(`${base}/admin`)
      .set(as("owner"))
      .send({ isActive: false });
    expect(last.status).toBe(409);
    expect(last.body.error.code).toBe("LAST_ADMIN");
  });
  it("refuses to change a school person's email", async () => {
    const { app, firebaseAuth, users } = build();
    const r = await request(app)
      .patch(`${base}/cashier`)
      .set(as("owner"))
      .send({ email: "other@x.com" });
    expect(r.status).toBe(400);
    expect(users.get("tvsm:cashier").email).toBe("cashier@x.com");
    expect(firebaseAuth.updateUser).not.toHaveBeenCalled();
  });
  it("resets any user password and revokes sessions", async () => {
    const { app, firebaseAuth } = build();
    const r = await request(app)
      .post(`${base}/cashier/reset-password`)
      .set(as("owner"))
      .send({ password: "N3w-strong-pass" });
    expect(r.status).toBe(204);
    expect(firebaseAuth.updateUser).toHaveBeenCalledWith("cashier", {
      password: "N3w-strong-pass",
    });
  });
  it("deletes only a user with no history, never the last Admin", async () => {
    const { app, history, users } = build();
    history.add("cashier");
    const h = await request(app).delete(`${base}/cashier`).set(as("owner"));
    expect(h.body.error.code).toBe("HAS_HISTORY");
    history.clear();
    expect(
      (await request(app).delete(`${base}/cashier`).set(as("owner"))).status,
    ).toBe(204);
    expect(users.has("tvsm:cashier")).toBe(false);
    expect(
      (await request(app).delete(`${base}/admin`).set(as("owner"))).body.error
        .code,
    ).toBe("LAST_ADMIN");
  });
  it("touches nothing on a sign-in account shared with the Owner", async () => {
    const { app, firebaseAuth, sharedUid } = build();
    sharedUid.v = "cashier";
    for (const [m, path, body] of [
      ["patch", `${base}/cashier`, { name: "Other Name" }],
      [
        "post",
        `${base}/cashier/reset-password`,
        { password: "N3w-strong-pass" },
      ],
      ["delete", `${base}/cashier`, undefined],
    ]) {
      const r = await request(app)[m](path).set(as("owner")).send(body);
      expect(r.status).toBe(409);
      expect(r.body.error.code).toBe("SHARED_ACCOUNT");
    }
    expect(firebaseAuth.updateUser).not.toHaveBeenCalled();
    expect(firebaseAuth.deleteUser).not.toHaveBeenCalled();
  });
  it("shows only this school's Owner activity", async () => {
    const { app } = build();
    await request(app).post(base).set(as("owner")).send({
      name: "New Cashier",
      email: "n@x.com",
      role: "cashier",
      password: "Str0ng-pass-1",
    });
    expect(
      (
        await request(app)
          .get("/api/owner/audit?tenantId=tvsm")
          .set(as("owner"))
      ).body.rows,
    ).toHaveLength(1);
    expect(
      (
        await request(app)
          .get("/api/owner/audit?tenantId=other")
          .set(as("owner"))
      ).body.rows,
    ).toHaveLength(0);
  });
  it("unknown school or user is 404", async () => {
    const { app } = build();
    expect(
      (await request(app).get("/api/owner/schools/nope/users").set(as("owner")))
        .status,
    ).toBe(404);
    expect(
      (await request(app).get(`${base}/ghost/activity`).set(as("owner")))
        .status,
    ).toBe(404);
  });
});

describe("Owner accounts: add, edit, suspend, reset password, delete", () => {
  it("lists the Owners with last sign-in and marks the one asking; everyone else is refused", async () => {
    const { app } = build();
    const r = await request(app).get("/api/owner/owners").set(as("owner"));
    expect(r.status).toBe(200);
    expect(r.body.rows).toHaveLength(2);
    expect(r.body.rows.find((o) => o.id === "o1").isYou).toBe(true);
    expect(r.body.rows.find((o) => o.id === "o2")).toMatchObject({
      email: "second@x.com",
      isActive: true,
      lastLoginAt: "T9",
      isYou: false,
    });
    expect(r.body.rows[0].firebaseUid).toBeUndefined();
    for (const t of ["admin", "cashier", "principal"])
      expect(
        (await request(app).get("/api/owner/owners").set(as(t))).status,
      ).toBe(403);
    expect((await request(app).get("/api/owner/owners")).status).toBe(401);
  });

  it("school roles cannot use any Owner-account route", async () => {
    const { app } = build();
    const calls = [
      ["post", "/api/owner/owners"],
      ["patch", "/api/owner/owners/o2"],
      ["post", "/api/owner/owners/o2/reset-password"],
      ["delete", "/api/owner/owners/o2"],
    ];
    for (const [m, u] of calls)
      expect((await request(app)[m](u).set(as("admin")).send({})).status).toBe(
        403,
      );
  });

  it("adds an Owner: Firebase account with role owner and no tenant, password never stored or audited", async () => {
    const { app, firebaseAuth, claims, audits, owners } = build();
    const r = await request(app)
      .post("/api/owner/owners")
      .set(as("owner"))
      .send({
        name: "New Owner",
        email: "New@X.com",
        password: "Str0ng-owner-pass",
      });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ email: "new@x.com", isActive: true });
    expect(claims["fb-1"]).toEqual({ role: "owner" });
    expect(owners.size).toBe(3);
    expect(JSON.stringify(audits)).not.toContain("Str0ng-owner-pass");
    expect(audits.at(-1)).toMatchObject({
      action: "create_owner",
      actorName: "Owner",
    });
    expect(firebaseAuth.deleteUser).not.toHaveBeenCalled();
  });

  it("needs 12 characters for an Owner password and a new email", async () => {
    const { app, fbUsers } = build();
    const weak = await request(app)
      .post("/api/owner/owners")
      .set(as("owner"))
      .send({ name: "New Owner", email: "n@x.com", password: "Short-pass" });
    expect(weak.status).toBe(400);
    fbUsers.set("fb-0", "taken@x.com");
    const dup = await request(app)
      .post("/api/owner/owners")
      .set(as("owner"))
      .send({
        name: "New Owner",
        email: "taken@x.com",
        password: "Str0ng-owner-pass",
      });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe("DUPLICATE");
  });

  it("does not leave a Firebase account behind when saving the Owner fails", async () => {
    const { app, firebaseAuth, platformStore } = build();
    platformStore.createOwner.mockRejectedValueOnce(new Error("db down"));
    const r = await request(app)
      .post("/api/owner/owners")
      .set(as("owner"))
      .send({
        name: "New Owner",
        email: "n@x.com",
        password: "Str0ng-owner-pass",
      });
    expect(r.status).toBe(500);
    expect(firebaseAuth.deleteUser).toHaveBeenCalledWith("fb-1");
  });

  it("edits the name only; an email change is refused", async () => {
    const { app, owners } = build();
    const ok = await request(app)
      .patch("/api/owner/owners/o2")
      .set(as("owner"))
      .send({ name: "Renamed Owner" });
    expect(ok.status).toBe(200);
    expect(owners.get("o2").name).toBe("Renamed Owner");
    const email = await request(app)
      .patch("/api/owner/owners/o2")
      .set(as("owner"))
      .send({ email: "other@x.com" });
    expect(email.status).toBe(400);
    expect(owners.get("o2").email).toBe("second@x.com");
  });

  it("suspends another Owner at once (record, Firebase account, open sessions) and can switch them back on", async () => {
    const { app, firebaseAuth, owners, audits } = build();
    const off = await request(app)
      .patch("/api/owner/owners/o2")
      .set(as("owner"))
      .send({ isActive: false });
    expect(off.status).toBe(200);
    expect(owners.get("o2").isActive).toBe(false);
    expect(firebaseAuth.updateUser).toHaveBeenCalledWith("owner2", {
      disabled: true,
    });
    expect(firebaseAuth.revokeRefreshTokens).toHaveBeenCalledWith("owner2");
    expect(audits.at(-1).action).toBe("suspend_owner");
    // a suspended Owner cannot use the panel
    expect(
      (await request(app).get("/api/owner/owners").set(as("owner2"))).status,
    ).toBe(403);
    const on = await request(app)
      .patch("/api/owner/owners/o2")
      .set(as("owner"))
      .send({ isActive: true });
    expect(on.status).toBe(200);
    expect(firebaseAuth.updateUser).toHaveBeenCalledWith("owner2", {
      disabled: false,
    });
    expect(audits.at(-1).action).toBe("reactivate_owner");
  });

  it("refuses to switch off yourself or the last active Owner", async () => {
    const { app, owners, platformStore, firebaseAuth } = build();
    const self = await request(app)
      .patch("/api/owner/owners/o1")
      .set(as("owner"))
      .send({ isActive: false });
    expect(self.status).toBe(409);
    expect(self.body.error.code).toBe("SELF");
    platformStore.countActiveOwners = async () => 0;
    const last = await request(app)
      .patch("/api/owner/owners/o2")
      .set(as("owner"))
      .send({ isActive: false });
    expect(last.status).toBe(409);
    expect(last.body.error.code).toBe("LAST_OWNER");
    expect(owners.get("o2").isActive).toBe(true);
    expect(firebaseAuth.updateUser).not.toHaveBeenCalled();
  });

  it("resets another Owner's password (12+ characters) and signs them out; nothing is audited with the value", async () => {
    const { app, firebaseAuth, audits } = build();
    const weak = await request(app)
      .post("/api/owner/owners/o2/reset-password")
      .set(as("owner"))
      .send({ password: "Short-pass" });
    expect(weak.status).toBe(400);
    const r = await request(app)
      .post("/api/owner/owners/o2/reset-password")
      .set(as("owner"))
      .send({ password: "N3w-owner-password" });
    expect(r.status).toBe(204);
    expect(firebaseAuth.updateUser).toHaveBeenCalledWith("owner2", {
      password: "N3w-owner-password",
    });
    expect(firebaseAuth.revokeRefreshTokens).toHaveBeenCalledWith("owner2");
    expect(JSON.stringify(audits)).not.toContain("N3w-owner-password");
    expect(audits.at(-1).action).toBe("reset_owner_password");
    expect(
      (
        await request(app)
          .post("/api/owner/owners/zzz/reset-password")
          .set(as("owner"))
          .send({ password: "N3w-owner-password" })
      ).status,
    ).toBe(404);
  });

  it("deletes another Owner: Firebase account and record, history kept as plain text", async () => {
    const { app, firebaseAuth, owners, audits } = build();
    const r = await request(app)
      .delete("/api/owner/owners/o2")
      .set(as("owner"));
    expect(r.status).toBe(204);
    expect(firebaseAuth.deleteUser).toHaveBeenCalledWith("owner2");
    expect(owners.has("o2")).toBe(false);
    expect(audits.at(-1)).toMatchObject({
      action: "delete_owner",
      actorName: "Owner",
      detail: { email: "second@x.com" },
    });
  });

  it("refuses to delete yourself, the last active Owner, or an account a school login still uses", async () => {
    const { app, owners, platformStore, firebaseAuth, addUser } = build();
    const self = await request(app)
      .delete("/api/owner/owners/o1")
      .set(as("owner"));
    expect(self.body.error.code).toBe("SELF");
    platformStore.countActiveOwners = async () => 0;
    const last = await request(app)
      .delete("/api/owner/owners/o2")
      .set(as("owner"));
    expect(last.body.error.code).toBe("LAST_OWNER");
    platformStore.countActiveOwners = async () => 1;
    // a school Admin that signs in with the same Firebase account as Owner 2
    addUser("tvsm", "owner2-school", "admin", {
      firebaseUid: "owner2",
      email: "shared@x.com",
    });
    const shared = await request(app)
      .delete("/api/owner/owners/o2")
      .set(as("owner"));
    expect(shared.status).toBe(409);
    expect(shared.body.error.code).toBe("SHARED_ACCOUNT");
    expect(owners.has("o2")).toBe(true);
    expect(firebaseAuth.deleteUser).not.toHaveBeenCalled();
  });

  it("a failed delete leaves the Owner switched off, never half-open, and can be repeated", async () => {
    const { app, firebaseAuth, owners } = build();
    firebaseAuth.deleteUser.mockRejectedValueOnce(new Error("firebase down"));
    const r = await request(app)
      .delete("/api/owner/owners/o2")
      .set(as("owner"));
    expect(r.status).toBe(500);
    expect(r.body.error.code).toBe("PARTIAL_DELETE");
    expect(owners.get("o2").isActive).toBe(false);
    const again = await request(app)
      .delete("/api/owner/owners/o2")
      .set(as("owner"));
    expect(again.status).toBe(204);
    expect(owners.has("o2")).toBe(false);
  });

  it("the recent Owner actions list shows only Owner-account actions", async () => {
    const { app } = build();
    await request(app)
      .patch("/api/owner/owners/o2")
      .set(as("owner"))
      .send({ isActive: false });
    await request(app)
      .patch("/api/owner/schools/tvsm/status")
      .set(as("owner"))
      .send({ status: "suspended", reason: "Fees not paid" });
    const r = await request(app)
      .get("/api/owner/audit?kind=owners")
      .set(as("owner"));
    expect(r.body.rows.map((x) => x.action)).toEqual(["suspend_owner"]);
  });

  it("the old Separate login route is gone", async () => {
    const { app } = build();
    const r = await request(app)
      .post("/api/owner/schools/tvsm/users/admin/separate-login")
      .set(as("owner"))
      .send({ email: "a@x.com", password: "N3w-strong-pass" });
    expect(r.status).toBe(404);
  });
});
