import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../app.js";
import { loadEnv } from "../config/env.js";
import { createLogger } from "../utils/logger.js";

/**
 * Through the REAL app: once a year is closed, financial writes to it get 409 SESSION_CLOSED
 * before any route code runs, for every role. Reads, setup and the next year stay open.
 */
const T = "tvsm";
const env = loadEnv({
  MONGODB_URI: "mongodb://unused",
  NODE_ENV: "test",
  DEFAULT_TENANT_ID: T,
});
const mk = (id, role) => ({ _id: id, firebaseUid: id, email: `${id}@x.com`, name: id, role, tenantId: T, isActive: true }); // prettier-ignore
const users = { admin: mk('admin', 'admin'), principal: mk('principal', 'principal'), cashier: mk('cashier', 'cashier') }; // prettier-ignore
const as = (t) => ({ Authorization: `Bearer ${t}` });
const ID = "a".repeat(24);
let closed;
let app;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-03-31T20:00:00+05:30")); // still 31 March, the year is closed
  closed = new Set(["2026-27"]);
  app = createApp(env, createLogger("silent"), {
    verifyToken: async (t) => ({ uid: t, role: t, tenantId: T }),
    userStore: {
      findByFirebaseUid: async (_t, uid) => users[uid],
      touchLogin: async () => {},
    },
    auditStore: { append: async () => {} },
    sessionStore: { isClosed: async (_t, fy) => closed.has(fy) },
  });
});
afterEach(() => vi.useRealTimers());

const code = (r) => r.body?.error?.code;
// [method, url, who]: financial writes that aim at today's year (closed in this test)
const FINANCIAL = [
  ["post", "/api/receipts", "cashier"],
  ["post", "/api/receipts/preview", "cashier"],
  ["post", `/api/receipts/${ID}/cancel`, "admin"],
  ["post", "/api/receipt-cancellations/" + ID + "/approve", "admin"],
  ["post", "/api/vouchers", "cashier"],
  ["post", "/api/expense-payments", "admin"],
  ["post", "/api/petty", "cashier"],
  ["post", "/api/transfers", "admin"],
  ["post", "/api/rebates", "admin"],
  ["post", "/api/old-dues/import", "admin"],
  ["post", "/api/transport/start", "cashier"],
];

describe("closed session: financial writes are refused for every role", () => {
  for (const [m, url, who] of FINANCIAL)
    it(`${m.toUpperCase()} ${url} as ${who} -> 409 SESSION_CLOSED`, async () => {
      const r = await request(app)[m](url).set(as(who)).send({});
      expect(r.status).toBe(409);
      expect(code(r)).toBe("SESSION_CLOSED");
    });

  it("a named closed year is refused even when today is in the next year", async () => {
    vi.setSystemTime(new Date("2027-04-05T10:00:00+05:30"));
    for (const [m, url] of [
      ["put", "/api/fee-structure/2026-27"],
      ["post", "/api/fee-plan/apply"],
      ["post", "/api/rebates"],
    ]) {
      const call = request(app)[m](url);
      const r = await call.set(as("admin")).send({ fy: "2026-27" });
      expect(code(r), url).toBe("SESSION_CLOSED");
    }
  });
});

describe("closed session: what stays open", () => {
  it("the next year is not frozen (the guard lets it reach the route)", async () => {
    vi.setSystemTime(new Date("2027-04-05T10:00:00+05:30"));
    for (const [m, url] of [
      ["post", "/api/receipts"],
      ["put", "/api/fee-structure/2027-28"],
    ]) {
      const r = await request(app)[m](url).set(as("admin")).send({});
      expect(code(r), url).not.toBe("SESSION_CLOSED");
    }
  });
  it("reading and printing are never blocked", async () => {
    const r = await request(app)
      .get("/api/receipts/" + ID)
      .set(as("admin"));
    expect(code(r)).not.toBe("SESSION_CLOSED");
  });
  it("setup that is not tied to a year (students, users, certificates) is not frozen", async () => {
    for (const [m, url] of [
      ["post", "/api/students"],
      ["post", "/api/users"],
      ["post", "/api/tc"],
    ]) {
      const r = await request(app)[m](url).set(as("admin")).send({});
      expect(code(r), url).not.toBe("SESSION_CLOSED");
    }
  });
  it("no sign-in answers 401, not 409 (a closed year is not revealed to strangers)", async () => {
    const r = await request(app).post("/api/receipts").send({});
    expect(r.status).toBe(401);
  });
});
