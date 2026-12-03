import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { loadEnv } from "../config/env.js";
import { createLogger } from "../utils/logger.js";

/**
 * "Try to break the login": the attacks someone would really try against School ID + email + password.
 * Real Express app and real middleware; only the database and Firebase are replaced.
 * One Firebase account = one email = one school, so a person is checked inside the school in their token.
 */
const env = loadEnv({
  MONGODB_URI: "mongodb://unused",
  NODE_ENV: "test",
  DEFAULT_TENANT_ID: "tvsm",
});
const WRONG =
  "The School ID, email or password is not correct. Please check and try again.";

function build() {
  const accounts = {
    // token -> { uid, claims }; people of two schools, plus the Owner
    tvsmAdmin: { uid: "u1", role: "admin", tenantId: "tvsm" },
    sunAdmin: { uid: "u2", role: "admin", tenantId: "s-sun123" },
    sunCashier: { uid: "u3", role: "cashier", tenantId: "s-sun123" },
    owner: { uid: "o1", role: "owner" },
    noClaim: { uid: "u1", role: "admin" }, // older sign-in: no school in the token
    forgedOwner: { uid: "u1", role: "owner" }, // a school person whose token claims Owner
    wrongSchool: { uid: "u1", role: "admin", tenantId: "s-sun123" }, // TVSM's uid, Sunrise's school
  };
  const people = {
    "tvsm:u1": {
      _id: "u1",
      firebaseUid: "u1",
      role: "admin",
      tenantId: "tvsm",
      isActive: true,
      name: "A",
      email: "a@x.com",
    },
    "s-sun123:u2": {
      _id: "u2",
      firebaseUid: "u2",
      role: "admin",
      tenantId: "s-sun123",
      isActive: true,
      name: "B",
      email: "b@x.com",
    },
    "s-sun123:u3": {
      _id: "u3",
      firebaseUid: "u3",
      role: "cashier",
      tenantId: "s-sun123",
      isActive: false,
      name: "C",
      email: "c@x.com",
    },
  };
  const schools = {
    tvsm: { tenantId: "tvsm", schoolId: "572078", status: "active" },
    "s-sun123": { tenantId: "s-sun123", schoolId: "SUN123", status: "active" },
  };
  const audit = [];
  const deps = {
    verifyToken: async (t) => {
      if (!accounts[t]) throw new Error("bad token");
      return accounts[t];
    },
    sessionStore: { isClosed: async () => false },
    userStore: {
      findByFirebaseUid: async (t, uid) => people[`${t}:${uid}`],
      touchLogin: async () => {},
    },
    auditStore: { append: async (e) => audit.push(e) },
    platformStore: {
      findOwnerByUid: async (uid) =>
        uid === "o1"
          ? { _id: "o1", email: "o@x.com", name: "Owner", isActive: true }
          : null,
      schoolStatus: async (t) => schools[t]?.status ?? null,
      getSchool: async (t) => schools[t] ?? null,
      touchOwnerLogin: async () => {},
    },
  };
  return { app: createApp(env, createLogger("silent"), deps), schools, audit };
}
const bearer = (t) => ({ Authorization: `Bearer ${t}` });
const me = (app, token, schoolId) => {
  const r = request(app).get("/api/auth/me").set(bearer(token));
  return schoolId === undefined ? r : r.set("X-School-Id", schoolId);
};

describe("School ID at sign-in", () => {
  it("accepts the right School ID in any letter case, with spaces around it", async () => {
    const { app } = build();
    expect((await me(app, "sunAdmin", "sun123")).status).toBe(200);
    expect((await me(app, "sunAdmin", "  SuN123 ")).status).toBe(200);
    expect((await me(app, "tvsmAdmin", "572078")).status).toBe(200);
  });
  it("another school's ID, an unknown ID and the Owner's ID all get the SAME refusal (nothing to learn)", async () => {
    const { app } = build();
    const bodies = [];
    for (const id of ["572078", "NOPE999", "00001", "sun12", "SUN1234"]) {
      const r = await me(app, "sunAdmin", id);
      expect(r.status, id).toBe(403);
      expect(r.body.error.code).toBe("WRONG_LOGIN");
      expect(r.body.error.message).toBe(WRONG);
      bodies.push(`${r.body.error.code}|${r.body.error.message}`);
    }
    expect(new Set(bodies).size).toBe(1);
  });
  it("the same account cannot get into a school by typing that school's ID", async () => {
    const { app } = build();
    const r = await me(app, "tvsmAdmin", "SUN123");
    expect(r.status).toBe(403);
    expect(r.body.error.code).toBe("WRONG_LOGIN");
  });
  it("the Owner needs 00001; a school ID is refused; a school person cannot use 00001", async () => {
    const { app } = build();
    expect((await me(app, "owner", "00001")).status).toBe(200);
    expect((await me(app, "owner", "572078")).status).toBe(403);
    expect((await me(app, "sunAdmin", "00001")).status).toBe(403);
  });
  it("odd School ID text never crashes the server (500) or gets in", async () => {
    const { app } = build();
    const odd = [
      '{"$ne":""}',
      "$ne",
      "' OR '1'='1",
      "<script>alert(1)</script>",
      "a".repeat(5000),
      "%00",
      "../../etc/passwd",
      "0",
      "null",
      "undefined",
    ];
    for (const id of odd) {
      const r = await me(app, "sunAdmin", id);
      expect(r.status, id.slice(0, 20)).toBe(403);
    }
  });
  it("a School ID sent twice (header smuggling) cannot match", async () => {
    const { app } = build();
    const r = await request(app)
      .get("/api/auth/me")
      .set(bearer("sunAdmin"))
      .set("X-School-Id", ["SUN123", "572078"]);
    expect(r.status).toBe(403);
  });
});

describe("the school comes from the signed token, never from what the browser says", () => {
  it("X-School-Id, X-Tenant-Id, query and body can never move a person into another school", async () => {
    const { app } = build();
    const r = await request(app)
      .get("/api/auth/me?tenantId=tvsm&schoolId=572078")
      .set({
        ...bearer("sunAdmin"),
        "X-Tenant-Id": "tvsm",
        "X-School-Id": "SUN123",
      });
    expect(r.status).toBe(200);
    expect(r.body.user.tenantId).toBe("s-sun123");
  });
  it("a valid token whose school does not hold that person is refused (no cross-school entry)", async () => {
    const { app } = build();
    expect(
      (await request(app).get("/api/students").set(bearer("wrongSchool")))
        .status,
    ).toBe(403);
  });
  it('a token that says "owner" but is not in the platform Owner list is refused everywhere', async () => {
    const { app } = build();
    for (const p of ["/api/owner/schools", "/api/auth/me", "/api/students"])
      expect(
        (await request(app).get(p).set(bearer("forgedOwner"))).status,
        p,
      ).toBe(403);
  });
  it("an older sign-in without a school in the token still works in the default school, with the right role", async () => {
    const { app } = build();
    expect((await me(app, "noClaim", "572078")).status).toBe(200);
  });
  it("a school Admin can never reach the Owner area, and the Owner never a school's data", async () => {
    const { app } = build();
    for (const t of ["tvsmAdmin", "sunAdmin"])
      expect(
        (await request(app).get("/api/owner/schools").set(bearer(t))).status,
      ).toBe(403);
    for (const p of [
      "/api/students",
      "/api/users",
      "/api/receipts",
      "/api/audit-log",
    ])
      expect((await request(app).get(p).set(bearer("owner"))).status, p).toBe(
        403,
      );
  });
});

describe("switched-off schools and accounts", () => {
  it("a switched-off school is refused at sign-in and everywhere, for every role; other schools are untouched", async () => {
    const { app, schools } = build();
    schools["s-sun123"].status = "suspended";
    const a = await me(app, "sunAdmin", "SUN123");
    expect(a.status).toBe(403);
    expect(
      (await request(app).get("/api/students").set(bearer("sunAdmin"))).body
        .error.code,
    ).toBe("SCHOOL_SUSPENDED");
    expect((await me(app, "tvsmAdmin", "572078")).status).toBe(200);
  });
  it("a deactivated person with a still-valid token is refused and the try is audited", async () => {
    const { app, audit } = build();
    const r = await me(app, "sunCashier", "SUN123");
    expect(r.status).toBe(403);
    expect(r.body.error.code).toBe("ACCOUNT_DISABLED");
    expect(audit.some((e) => e.action === "login_blocked")).toBe(true);
  });
});

describe("guessing", () => {
  it("no token, a forged token or a non-Bearer header is 401 even with the right School ID", async () => {
    const { app } = build();
    expect(
      (await request(app).get("/api/auth/me").set("X-School-Id", "572078"))
        .status,
    ).toBe(401);
    expect((await me(app, "forged", "572078")).status).toBe(401);
    expect(
      (
        await request(app)
          .get("/api/auth/me")
          .set("Authorization", "Basic abc")
          .set("X-School-Id", "572078")
      ).status,
    ).toBe(401);
  });
  it("trying many School IDs in a minute is stopped with 429", async () => {
    const { app } = build();
    let last = 0;
    for (let i = 0; i < 35; i += 1)
      last = (await me(app, "sunAdmin", `GUESS${i}`)).status;
    expect(last).toBe(429);
  });
  it("the refusal text never says which part was wrong or whether a school exists", async () => {
    const { app } = build();
    const r = await me(app, "sunAdmin", "NOPE999");
    expect(r.text).not.toMatch(/exist|not found|unknown|suspend|tvsm|sun123/i);
  });
});
