import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { loadEnv } from "../config/env.js";
import { HARD_RESET_PLAN, sameKey, sameSecret } from "../services/hardReset.js";
import { createLogger } from "../utils/logger.js";

const T = "tvsm";
const base = {
  MONGODB_URI: "mongodb://unused",
  NODE_ENV: "test",
  DEFAULT_TENANT_ID: T,
};
const mk = (id, role) => ({
  _id: id,
  firebaseUid: id,
  email: `${id}@x.com`,
  name: id,
  role,
  tenantId: T,
  isActive: true,
});
const users = {
  admin: mk("admin", "admin"),
  principal: mk("principal", "principal"),
  cashier: mk("cashier", "cashier"),
};
const as = (t) => ({ Authorization: `Bearer ${t}` });
const CFG = {
  enabled: true,
  key: "Key-123",
  question: "First school?",
  answer: "Nepanagar Public",
  webApiKey: "web",
};
const good = {
  password: "pw",
  key: "Key-123",
  answer: " nepanagar   PUBLIC ",
  reason: "Go live clean",
  phrase: "ERASE ALL DATA",
};

let audit;
let backupAt;
let passwordOk;
let wiped;
let app;
// `schoolRoles` is never set by the server (the Owner action comes in P6). These tests set it to
// keep every lock proven until then; "as deployed" below runs without it.
const build = (hardReset = { ...CFG, schoolRoles: ["admin"] }) => {
  app = createApp(loadEnv(base), createLogger("silent"), {
    verifyToken: async (t) => ({ uid: t, role: t, tenantId: T }),
    sessionStore: { isClosed: async () => false }, // closed-session guard asks this on every write
    userStore: {
      findByFirebaseUid: async (_t, uid) => users[uid],
      touchLogin: async () => {},
    },
    auditStore: {
      append: async (e) => audit.push(e),
      list: async () => ({
        rows: backupAt ? [{ at: backupAt }] : [],
        total: 0,
      }),
    },
    hardReset,
    hardResetLimit: 100, // production allows 5 tries an hour
    verifyPassword: async () => passwordOk,
    runWipe: async (_t, opts) => {
      wiped.push(opts);
      return { removed: { Student: 3 }, reset: [] };
    },
  });
};
const go = (who, over = {}) =>
  request(app)
    .post("/api/system/hard-reset")
    .set(as(who))
    .send({ ...good, ...over });
beforeEach(() => {
  audit = [];
  backupAt = new Date();
  passwordOk = true;
  wiped = [];
  build();
});

describe("hard reset", () => {
  it("is off by default: status says so and the erase is refused", async () => {
    build({ enabled: false, schoolRoles: ["admin"] });
    expect(
      (await request(app).get("/api/system/hard-reset/status").set(as("admin")))
        .body,
    ).toEqual({ enabled: false });
    const r = await go("admin");
    expect(r.status).toBe(403);
    expect(r.body.error.code).toBe("HARD_RESET_DISABLED");
    expect(wiped).toHaveLength(0);
  });
  it("as deployed, no school role can run it, even when switched on", async () => {
    build(CFG);
    for (const who of ["admin", "principal", "cashier"])
      expect((await go(who)).status).toBe(403);
    expect((await go("admin")).body.error.code).toBe("OWNER_ONLY");
    expect(
      (await request(app).get("/api/system/hard-reset/status").set(as("admin")))
        .body,
    ).toEqual({ enabled: false });
    expect(wiped).toHaveLength(0);
  });
  it("Admin only", async () => {
    for (const who of ["principal", "cashier"]) {
      expect((await go(who)).status).toBe(403);
      expect(
        (await request(app).get("/api/system/hard-reset/status").set(as(who)))
          .status,
      ).toBe(403);
    }
    expect(wiped).toHaveLength(0);
  });
  it("status shows the question (never the answer) and whether a fresh backup exists", async () => {
    const s = (
      await request(app).get("/api/system/hard-reset/status").set(as("admin"))
    ).body;
    expect(s).toMatchObject({
      enabled: true,
      question: "First school?",
      backupFresh: true,
    });
    expect(JSON.stringify(s)).not.toContain("Nepanagar");
    backupAt = new Date(Date.now() - 20 * 60_000);
    expect(
      (await request(app).get("/api/system/hard-reset/status").set(as("admin")))
        .body.backupFresh,
    ).toBe(false);
  });
  it("every lock must pass: phrase, key, answer, password, fresh backup", async () => {
    expect(
      (await go("admin", { phrase: "erase all data" })).body.error.code,
    ).toBe("PHRASE_WRONG");
    expect((await go("admin", { key: "key-123" })).body.error.code).toBe(
      "RESET_REFUSED",
    );
    expect((await go("admin", { answer: "other" })).body.error.code).toBe(
      "RESET_REFUSED",
    );
    passwordOk = false;
    expect((await go("admin")).body.error.code).toBe("RESET_REFUSED");
    passwordOk = true;
    backupAt = null;
    expect((await go("admin")).body.error.code).toBe("BACKUP_REQUIRED");
    expect((await go("admin", { reason: "no" })).status).toBe(400);
    expect(wiped).toHaveLength(0);
    // wrong key / answer / password attempts are written to the audit log
    expect(audit.filter((a) => a.entity === "hard_reset").length).toBe(3);
  });
  it("with everything right: audit first, then erase; the audit log itself is kept", async () => {
    const r = await go("admin");
    expect(r.status).toBe(200);
    expect(r.body.removed).toEqual({ Student: 3 });
    expect(
      audit.find((a) => a.entity === "hard_reset" && a.action === "delete")
        .reason,
    ).toBe("Go live clean");
    expect(wiped).toHaveLength(1);
    expect(wiped[0].plan).toBe(HARD_RESET_PLAN);
    const audited = wiped[0].plan.find((p) => p.name === "AuditLog");
    expect(audited.action).toBe("keep");
    expect(wiped[0].plan.find((p) => p.name === "User").action).toBe("keep");
    expect(wiped[0].plan.find((p) => p.name === "Receipt").action).toBe("wipe");
  });
});

describe("secret comparison and settings", () => {
  it("the answer ignores case and extra spaces; the key does not", () => {
    expect(sameSecret("  Nepanagar   public ", "nepanagar public")).toBe(true);
    expect(sameSecret("nepanagar", "nepanagar public")).toBe(false);
    expect(sameKey("Abc", "abc")).toBe(false);
    expect(sameKey("Abc", "Abc")).toBe(true);
  });
  it("the server refuses to start with hard reset on but a lock missing", () => {
    expect(() =>
      loadEnv({ ...base, HARD_RESET_ENABLED: "yes", HARD_RESET_KEY: "k" }),
    ).toThrow(/HARD_RESET_QUESTION/);
    expect(() =>
      loadEnv({
        ...base,
        HARD_RESET_ENABLED: "yes",
        HARD_RESET_KEY: "k",
        HARD_RESET_QUESTION: "q",
        HARD_RESET_ANSWER: "a",
        FIREBASE_WEB_API_KEY: "w",
      }),
    ).not.toThrow();
    expect(loadEnv(base).HARD_RESET_ENABLED).toBe("no");
  });
});

describe("Owner hard reset of one school (P6)", () => {
  let plat;
  let ownerApp;
  const school = { tenantId: "s-sps", name: "Sunrise Public School" };
  const buildOwner = (hardReset = CFG) => {
    plat = [];
    ownerApp = createApp(loadEnv(base), createLogger("silent"), {
      verifyToken: async (t) => ({
        uid: t,
        role: t === "owner" ? "owner" : t,
        tenantId: t === "owner" ? undefined : T,
      }),
      sessionStore: { isClosed: async () => false },
      userStore: {
        findByFirebaseUid: async (_t, uid) => users[uid],
        touchLogin: async () => {},
      },
      platformStore: {
        findOwnerByUid: async () => ({
          _id: "o1",
          email: "owner@aksoftech.in",
          name: "Owner",
          isActive: true,
        }),
        schoolStatus: async () => "active",
        getSchool: async (t) => (t === school.tenantId ? school : null),
        audit: async (e) => plat.push(e),
      },
      auditStore: {
        append: async () => {},
        list: async () => ({
          rows: backupAt ? [{ at: backupAt }] : [],
          total: 0,
        }),
      },
      hardReset,
      hardResetLimit: 100,
      verifyPassword: async () => passwordOk,
      runWipe: async (t, opts) => {
        wiped.push({ tenantId: t, ...opts });
        return { removed: { Student: 3 }, reset: [] };
      },
    });
  };
  const run = (who = "owner", over = {}, t = school.tenantId) =>
    request(ownerApp)
      .post(`/api/owner/schools/${t}/hard-reset`)
      .set(as(who))
      .send({ ...good, ...over });
  beforeEach(() => buildOwner());

  it("the Owner erases that one school; the Owner audit is written first, with the reason and no values", async () => {
    const r = await run();
    expect(r.status).toBe(200);
    expect(r.body.removed).toEqual({ Student: 3 });
    expect(wiped).toHaveLength(1);
    expect(wiped[0]).toMatchObject({ tenantId: "s-sps", role: "owner" });
    expect(plat[0]).toMatchObject({
      action: "hard_reset",
      targetTenantId: "s-sps",
    });
    expect(JSON.stringify(plat)).not.toMatch(/pw|Key-123|nepanagar/i);
  });
  it("no school role can use the Owner route, and the Owner cannot use school routes", async () => {
    for (const who of ["admin", "principal", "cashier"])
      expect((await run(who)).status, who).toBe(403);
    expect(
      (await request(ownerApp).post("/api/system/hard-reset").set(as("owner")).send(good)).status,
    ).toBe(403); // prettier-ignore
    expect(wiped).toHaveLength(0);
  });
  it("is off by default; unknown school is 404", async () => {
    buildOwner({ enabled: false });
    const r = await run();
    expect(r.status).toBe(403);
    expect(r.body.error.code).toBe("HARD_RESET_DISABLED");
    buildOwner();
    expect((await run("owner", {}, "s-nope")).status).toBe(404);
    expect(wiped).toHaveLength(0);
  });
  it("each lock refuses on its own: key, answer, password, phrase, and a backup of that school within 15 minutes", async () => {
    expect((await run("owner", { key: "key-123" })).status).toBe(403);
    expect((await run("owner", { answer: "wrong" })).status).toBe(403);
    passwordOk = false;
    expect((await run()).status).toBe(403);
    passwordOk = true;
    expect((await run("owner", { phrase: "erase all data" })).status).toBe(422);
    backupAt = new Date(Date.now() - 16 * 60_000);
    const old = await run();
    expect(old.status).toBe(409);
    expect(old.body.error.code).toBe("BACKUP_REQUIRED");
    backupAt = null;
    expect((await run()).status).toBe(409);
    expect(wiped).toHaveLength(0);
    // refusals of the three secrets are recorded, never the secrets themselves
    expect(plat.filter((e) => e.action === "hard_reset_refused")).toHaveLength(
      3,
    );
  });
  it("status shows the school name, the question (never the answer) and whether a fresh backup exists", async () => {
    const s = (
      await request(ownerApp)
        .get("/api/owner/schools/s-sps/hard-reset/status")
        .set(as("owner"))
    ).body;
    expect(s).toMatchObject({
      enabled: true,
      name: "Sunrise Public School",
      question: "First school?",
      backupFresh: true,
    });
    expect(JSON.stringify(s)).not.toMatch(/nepanagar|Key-123/i);
  });
});
