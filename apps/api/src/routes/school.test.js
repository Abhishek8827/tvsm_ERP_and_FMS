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
const users = Object.fromEntries(
  ["admin", "principal", "cashier"].map((r) => [
    r,
    {
      _id: r,
      firebaseUid: r,
      email: `${r}@x.com`,
      name: r,
      role: r,
      tenantId: TENANT,
      isActive: true,
    },
  ]),
);
users["other-admin"] = {
  _id: "oa",
  firebaseUid: "other-admin",
  email: "oa@o.com",
  name: "OA",
  role: "admin",
  tenantId: "other",
  isActive: true,
};
const as = (t) => ({ Authorization: `Bearer ${t}` });

const png = (w, h, extra = 0) => {
  const b = Buffer.alloc(33 + extra);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
  b.writeUInt32BE(13, 8);
  b.write("IHDR", 12);
  b.writeUInt32BE(w, 16);
  b.writeUInt32BE(h, 20);
  return b;
};

function build(saved = null) {
  let doc = saved;
  const audits = [];
  const schoolStore = {
    get: vi.fn(async () => doc),
    save: vi.fn(
      async ({ fields, user }) =>
        (doc = {
          ...(doc ?? {}),
          ...fields,
          updatedByName: user.name,
          updatedAt: "now",
        }),
    ),
    setImage: vi.fn(
      async ({ kind, dataUrl }) => (doc = { ...(doc ?? {}), [kind]: dataUrl }),
    ),
    clearImage: vi.fn(async ({ kind }) => {
      const { [kind]: _gone, ...rest } = doc ?? {};
      return (doc = rest);
    }),
  };
  const deps = {
    verifyToken: async (t) => ({
      uid: t,
      role: users[t].role,
      tenantId: users[t].tenantId,
    }),
    sessionStore: { isClosed: async () => false },
    userStore: {
      findByFirebaseUid: async (_t, uid) => users[uid],
      touchLogin: async () => {},
    },
    auditStore: { append: async (a) => audits.push(a) },
    schoolStore,
  };
  return {
    app: createApp(env, createLogger("silent"), deps),
    schoolStore,
    audits,
  };
}
const valid = {
  name: "Sunrise Public School",
  shortName: "SPS",
  addressLine: "Main Road, Town",
  streetLine: "Main Road, Town, Dist X",
  societyLine: "Managed by Sunrise Society",
  registrationNo: "R-1",
  affiliationNo: "A-2",
  schoolCode: "U-3",
  email: "office@sps.in",
  mobiles: ["9876543210"],
  principalName: "Mrs. A. Sharma",
};
const upload = (app, kind, buf, who = "admin") =>
  request(app)
    .post(`/api/school/image/${kind}`)
    .set(as(who))
    .set("Content-Type", "application/octet-stream")
    .send(buf);

describe("School profile", () => {
  it("a school with no saved profile shows the built-in details", async () => {
    const { app } = build();
    const r = await request(app).get("/api/school").set(as("cashier"));
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({
      saved: false,
      shortName: "TVSM",
      hasLogo: false,
      hasSignature: false,
    });
    expect(r.body.name).toMatch(/THAKUR VIRENDRA/);
  });
  it("every role can read; only the Admin can change", async () => {
    const { app } = build();
    for (const who of ["principal", "cashier"])
      expect(
        (await request(app).put("/api/school").set(as(who)).send(valid)).status,
      ).toBe(403);
    expect((await request(app).get("/api/school")).status).toBe(401);
  });
  it("Admin saves the text fields; saved values replace the defaults; the change is audited", async () => {
    const { app, schoolStore, audits } = build();
    const r = await request(app)
      .put("/api/school")
      .set(as("admin"))
      .send(valid);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({
      name: "Sunrise Public School",
      saved: true,
      principalName: "Mrs. A. Sharma",
    });
    expect(schoolStore.save.mock.calls[0][0].tenantId).toBe(TENANT);
    expect(audits.at(-1)).toMatchObject({
      entity: "school_profile",
      action: "update",
    });
    expect(audits.at(-1).newValue.name).toBe("Sunrise Public School");
    const g = await request(app).get("/api/school").set(as("principal"));
    expect(g.body.name).toBe("Sunrise Public School");
  });
  it("refuses a bad e-mail, a bad mobile or an empty name", async () => {
    const { app } = build();
    for (const bad of [
      { email: "nope" },
      { mobiles: ["abc"] },
      { name: " " },
      { shortName: "" },
    ]) {
      const r = await request(app)
        .put("/api/school")
        .set(as("admin"))
        .send({ ...valid, ...bad });
      expect(r.status).toBe(400);
    }
  });

  it("logo: a square PNG is stored; the audit says it changed but never holds the picture", async () => {
    const { app, audits } = build();
    const r = await upload(app, "logo", png(300, 300));
    expect(r.status).toBe(200);
    expect(r.body.hasLogo).toBe(true);
    expect(JSON.stringify(r.body)).not.toMatch(/base64/); // the picture itself is fetched separately
    const pic = await request(app)
      .get("/api/school/image/logo")
      .set(as("cashier"));
    expect(pic.body.dataUrl).toMatch(/^data:image\/png;base64,/);
    expect(JSON.stringify(audits.at(-1))).not.toMatch(/base64/);
  });
  it("logo: refused when not square, too big, or not a PNG/JPG", async () => {
    const { app, schoolStore } = build();
    const wide = await upload(app, "logo", png(400, 200));
    expect(wide.status).toBe(422);
    expect(wide.body.error.code).toBe("IMAGE_NOT_SQUARE");
    const big = await upload(app, "logo", png(300, 300, 520 * 1024));
    expect(big.body.error.code).toBe("IMAGE_TOO_BIG");
    const svg = await upload(
      app,
      "logo",
      Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'.padEnd(60)),
    );
    expect(svg.body.error.code).toBe("IMAGE_TYPE");
    expect(schoolStore.setImage).not.toHaveBeenCalled();
  });
  it("signature: any shape is fine; unknown picture kind is 404; only the Admin uploads", async () => {
    const { app } = build();
    expect((await upload(app, "signature", png(400, 120))).status).toBe(200);
    expect((await upload(app, "stamp", png(10, 10))).status).toBe(404);
    expect((await upload(app, "logo", png(300, 300), "cashier")).status).toBe(
      403,
    );
  });
  it("removing a picture clears it", async () => {
    const { app } = build({ logo: "data:image/png;base64,AAA" });
    const r = await request(app)
      .delete("/api/school/image/logo")
      .set(as("admin"));
    expect(r.status).toBe(200);
    expect(r.body.hasLogo).toBe(false);
    expect(
      (await request(app).get("/api/school/image/logo").set(as("admin")))
        .status,
    ).toBe(404);
  });
});

describe("a school that is not the first starts blank", () => {
  it("never shows TVSM's name, address, contacts or built-in logo", async () => {
    const { app } = build();
    const r = await request(app).get("/api/school").set(as("other-admin"));
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({
      name: "",
      addressLine: "",
      email: "",
      mobiles: [],
      affiliationNo: "",
      builtInLogo: false,
    });
  });
  it("TVSM keeps its built-in details and logo", async () => {
    const { app } = build();
    const r = await request(app).get("/api/school").set(as("admin"));
    expect(r.body.name).toMatch(/THAKUR/i);
    expect(r.body.builtInLogo).toBe(true);
  });
});
