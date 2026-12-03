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
const PHOTO = `data:image/jpeg;base64,${"A".repeat(200)}`;

let db;
let audit;
let app;
beforeEach(() => {
  db = {
    cashier: {
      _id: "c1",
      firebaseUid: "cashier",
      email: "c@x.com",
      name: "Asha Cashier",
      role: "cashier",
      tenantId: TENANT,
      isActive: true,
    },
  };
  audit = [];
  app = createApp(env, createLogger("silent"), {
    verifyToken: async (t) => ({ uid: t, role: "cashier", tenantId: TENANT }),
    sessionStore: { isClosed: async () => false }, // closed-session guard asks this on every write
    userStore: {
      findByFirebaseUid: async (_t, uid) => db[uid] ?? null,
      touchLogin: async () => {},
      update: async (_t, _id, patch) => Object.assign(db.cashier, patch),
    },
    auditStore: { append: async (e) => audit.push(e) },
  });
});
const as = { Authorization: "Bearer cashier" };

describe("PATCH /api/auth/profile (everyone, only their own name and photo)", () => {
  it("needs a login", async () => {
    expect(
      (await request(app).patch("/api/auth/profile").send({ name: "Zed" }))
        .status,
    ).toBe(401);
  });
  it("changes the name and the photo, writes an audit entry, and /auth/me shows them", async () => {
    const r = await request(app)
      .patch("/api/auth/profile")
      .set(as)
      .send({ name: "Asha K", photo: PHOTO });
    expect(r.status).toBe(200);
    expect(r.body.user).toMatchObject({
      name: "Asha K",
      photo: PHOTO,
      role: "cashier",
    });
    expect(audit[0]).toMatchObject({
      action: "update",
      entity: "user_profile",
      oldValue: { name: "Asha Cashier", hadPhoto: false },
      newValue: { name: "Asha K", hasPhoto: true },
    });
    expect(JSON.stringify(audit)).not.toContain("AAAA"); // the photo itself is never logged
    const me = await request(app).get("/api/auth/me").set(as);
    expect(me.body.user).toMatchObject({ name: "Asha K", photo: PHOTO });
  });
  it("null removes the photo", async () => {
    db.cashier.photo = PHOTO;
    const r = await request(app)
      .patch("/api/auth/profile")
      .set(as)
      .send({ photo: null });
    expect(r.status).toBe(200);
    expect(r.body.user.photo).toBeNull();
  });
  it("rejects a non-image, an oversized photo, a short name and an empty change", async () => {
    const bad = [
      { photo: "data:text/html;base64,AAAA" },
      { photo: `data:image/png;base64,${"A".repeat(80_000)}` },
      { name: "A" },
      {},
    ];
    for (const body of bad)
      expect(
        (await request(app).patch("/api/auth/profile").set(as).send(body))
          .status,
      ).toBe(400);
  });
  it("cannot change the role or the email", async () => {
    await request(app)
      .patch("/api/auth/profile")
      .set(as)
      .send({ name: "Asha K", role: "admin", email: "x@y.com" });
    expect(db.cashier.role).toBe("cashier");
    expect(db.cashier.email).toBe("c@x.com");
  });
});
