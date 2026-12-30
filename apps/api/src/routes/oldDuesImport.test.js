import request from "supertest";
import writeXlsxFile from "write-excel-file/node";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../app.js";
import { loadEnv } from "../config/env.js";
import { OLD_DUES_HEADERS } from "../services/oldDuesImport.js";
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
const state = { openFys: [] };
function build() {
  state.openFys = [];
  const charges = [];
  const audit = [];
  const auth = {
    verifyToken: async (t) => ({ uid: t, role: t, tenantId: TENANT }),
    sessionStore: {
      isClosed: async () => false,
      openFys: async () => state.openFys,
    }, // guard + older-year check
    userStore: {
      findByFirebaseUid: async (_t, uid) => users[uid],
      touchLogin: async () => {},
    },
    auditStore: { append: async (e) => audit.push(e) },
    studentStore: {
      idsByAdmissionNo: async (_t, nos) =>
        new Map(
          nos.filter((x) => ["1", "2"].includes(x)).map((x) => [x, `id${x}`]),
        ),
    },
    chargeStore: {
      openingKeys: async () =>
        new Set(charges.map((c) => `${c.studentId}|${c.head}`)),
      postBatch: async (_t, _fy, items) => {
        charges.push(...items);
        return items.length;
      },
    },
  };
  return { app: createApp(env, createLogger("silent"), auth), charges, audit };
}
const as = (t) => ({ Authorization: `Bearer ${t}` });
const file = (rows) => writeXlsxFile([OLD_DUES_HEADERS, ...rows]).toBuffer();
const send = (app, buf, commit, who = "admin") =>
  request(app)
    .post(`/api/old-dues/import?commit=${commit}`)
    .set(as(who))
    .set("Content-Type", "application/octet-stream")
    .send(buf);

describe("old fees Excel import", () => {
  it("is refused while an OLDER year is still open (a newer year gets old fees only from that close)", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date("2027-04-05T10:00:00+05:30")); // already 2027-28
      const { app, charges } = build();
      state.openFys = ["2026-27"];
      const buf = await file([["1", 5000, 0]]);
      const r = await send(app, buf, "true");
      expect(r.status).toBe(409);
      expect(r.body.error.code).toBe("OLD_YEAR_STILL_OPEN");
      expect(charges).toEqual([]);
      // once the older year is closed, the same file imports
      state.openFys = ["2027-28"];
      expect((await send(app, buf, "true")).status).toBe(200);
    } finally {
      vi.useRealTimers();
    }
  });

  it("refuses a sheet of more than 5000 rows and a file over 5 MB, and saves nothing", async () => {
    const { app, charges } = build();
    const rows = Array.from({ length: 5001 }, () => ["1", 100, null]);
    const many = await send(app, await file(rows), "true");
    expect(many.status).toBe(400);
    expect(many.body.error.code).toBe("TOO_MANY_ROWS");
    // a file exactly at the row limit is still read (5000 data rows)
    const edge = await send(app, await file(rows.slice(0, 5000)), "false");
    expect(edge.status).toBe(200);
    const huge = await send(
      app,
      Buffer.alloc(5 * 1024 * 1024 + 1024, 1),
      "true",
    );
    expect(huge.status).toBe(413);
    expect(charges).toEqual([]);
  }, 60_000);

  it("is Admin only", async () => {
    const { app } = build();
    const buf = await file([["1", 100, null]]);
    expect((await send(app, buf, false, "cashier")).status).toBe(403);
    expect((await send(app, buf, false, "principal")).status).toBe(403);
    expect(
      (await request(app).get("/api/old-dues/template").set(as("cashier")))
        .status,
    ).toBe(403);
    expect(
      (await request(app).get("/api/old-dues/template").set(as("admin")))
        .status,
    ).toBe(200);
  });

  it("checking saves nothing; importing saves old school and old transport charges in paise", async () => {
    const { app, charges, audit } = build();
    const buf = await file([
      ["1", 3000, 1500.5],
      ["2", null, 700],
    ]);
    const check = await send(app, buf, false);
    expect(check.body).toMatchObject({
      committed: false,
      ready: 3,
      skipped: 0,
    });
    expect(charges).toHaveLength(0);
    const done = await send(app, buf, true);
    expect(done.body).toMatchObject({ committed: true, created: 3 });
    expect(charges).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          studentId: "id1",
          head: "old_fees",
          period: "opening",
          amountPaise: 300000,
        }),
        expect.objectContaining({
          studentId: "id1",
          head: "transport_old",
          amountPaise: 150050,
        }),
        expect.objectContaining({
          studentId: "id2",
          head: "transport_old",
          amountPaise: 70000,
        }),
      ]),
    );
    expect(audit.some((e) => e.entity === "old_dues_import")).toBe(true);
  });

  it("importing the same file twice adds nothing the second time", async () => {
    const { app, charges } = build();
    const buf = await file([["1", 3000, null]]);
    await send(app, buf, true);
    const second = await send(app, buf, true);
    expect(second.body.created).toBe(0);
    expect(second.body.errors[0].message).toMatch(/already imported/);
    expect(charges).toHaveLength(1);
  });

  it("lists bad rows: unknown student, bad amount, repeated SCH., nothing to import", async () => {
    const { app } = build();
    const r = await send(
      app,
      await file([
        ["99", 100, null],
        ["1", "abc", null],
        ["2", 0, null],
        ["2", 50, null],
        ["2", 60, null],
      ]),
      false,
    );
    const messages = r.body.errors.map((e) => e.message).join(" | ");
    expect(messages).toMatch(/not found/);
    expect(messages).toMatch(/not a valid amount/);
    expect(messages).toMatch(/empty or zero/);
    expect(messages).toMatch(/repeated/);
  });
});
