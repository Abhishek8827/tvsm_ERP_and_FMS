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
const users = { admin: mk('admin', 'admin'), principal: mk('principal', 'principal'), cashier: mk('cashier', 'cashier') }; // prettier-ignore
const as = (t) => ({ Authorization: `Bearer ${t}` });

let audit;
let state; // fake store: pin, tries
let app;
beforeEach(() => {
  audit = [];
  state = { pin: null, tries: 0, lockedUntil: null };
  const settingsLockStore = {
    isSet: async () => state.pin !== null,
    setup: async ({ pin }) => {
      if (state.pin !== null) return false;
      state.pin = pin;
      return true;
    },
    verify: async ({ pin }) => {
      if (state.pin === null) return { notSet: true };
      if (state.lockedUntil) return { locked: true, minutes: 5 };
      if (pin === state.pin) return { ok: true };
      state.tries += 1;
      if (state.tries >= 5) {
        state.lockedUntil = true;
        return { locked: true, minutes: 5 };
      }
      return { wrong: true, triesLeft: 5 - state.tries };
    },
    change: async ({ newPin }) => {
      state.pin = newPin;
    },
  };
  app = createApp(env, createLogger("silent"), {
    verifyToken: async (t) => ({ uid: t, role: t, tenantId: T }),
    sessionStore: { isClosed: async () => false }, // closed-session guard asks this on every write
    userStore: {
      findByFirebaseUid: async (_t, uid) => users[uid],
      touchLogin: async () => {},
    },
    auditStore: { append: async (e) => audit.push(e) },
    settingsLockStore,
  });
});
const post = (who, path, body) => request(app).post(`/api/settings-lock/${path}`).set(as(who)).send(body); // prettier-ignore

describe("Settings PIN lock", () => {
  it("only the Admin can use it", async () => {
    for (const who of ["principal", "cashier"])
      expect(
        (await request(app).get("/api/settings-lock/status").set(as(who)))
          .status,
      ).toBe(403);
    expect((await request(app).get("/api/settings-lock/status")).status).toBe(
      401,
    );
  });
  it("first visit: no PIN yet; setup makes one (4 digits only), and cannot be repeated", async () => {
    expect((await request(app).get('/api/settings-lock/status').set(as('admin'))).body).toEqual({ set: false }); // prettier-ignore
    expect((await post("admin", "setup", { pin: "12ab" })).status).toBe(400);
    expect((await post("admin", "setup", { pin: "123" })).status).toBe(400);
    expect((await post("admin", "setup", { pin: "1234" })).status).toBe(201);
    expect((await post("admin", "setup", { pin: "9999" })).status).toBe(409);
    expect(audit.map((a) => a.entity)).toEqual(["settings_lock"]);
    expect(JSON.stringify(audit)).not.toContain("1234");
  });
  it("verify: right PIN opens, wrong PIN is refused with tries left, five wrong tries lock it", async () => {
    await post("admin", "setup", { pin: "1234" });
    expect((await post("admin", "verify", { pin: "1234" })).status).toBe(200);
    const w = await post("admin", "verify", { pin: "0000" });
    expect(w.status).toBe(403);
    expect(w.body.error.code).toBe("PIN_WRONG");
    for (let i = 0; i < 3; i += 1)
      await post("admin", "verify", { pin: "0000" });
    const last = await post("admin", "verify", { pin: "0000" });
    expect(last.status).toBe(429);
    expect((await post("admin", "verify", { pin: "1234" })).status).toBe(429); // even the right one, while locked
  });
  it("change needs the current PIN", async () => {
    await post("admin", "setup", { pin: "1234" });
    expect(
      (await post("admin", "change", { currentPin: "0000", newPin: "5678" }))
        .status,
    ).toBe(403);
    expect(
      (await post("admin", "change", { currentPin: "1234", newPin: "5678" }))
        .status,
    ).toBe(200);
    expect((await post("admin", "verify", { pin: "5678" })).status).toBe(200);
  });
});
