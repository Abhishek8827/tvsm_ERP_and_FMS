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
const as = (t) => ({ Authorization: `Bearer ${t}` });

function build() {
  const studentList = vi.fn(async () => ({
    rows: [
      {
        _id: "s1",
        name: "Aarav Sharma",
        admissionNo: "10",
        classKey: "5th",
        section: "A",
        contactNo: "9876543210",
        address: "Secret lane",
      },
    ],
  }));
  const receiptList = vi.fn(async () => ({
    rows: [
      {
        _id: "r1",
        number: "2026-27/S-0001",
        student: { name: "Aarav Sharma" },
        totalPaise: 150000,
        status: "valid",
      },
    ],
  }));
  const deps = {
    verifyToken: async (t) => ({ uid: t, role: t, tenantId: TENANT }),
    sessionStore: { isClosed: async () => false },
    userStore: {
      findByFirebaseUid: async (_t, uid) => users[uid],
      touchLogin: async () => {},
    },
    auditStore: { append: async () => {} },
    studentStore: { list: studentList },
    receiptStore: { list: receiptList },
  };
  return {
    app: createApp(env, createLogger("silent"), deps),
    studentList,
    receiptList,
  };
}

describe("GET /api/search", () => {
  it("every signed-in role gets students and receipts, with only small fields", async () => {
    const { app, studentList, receiptList } = build();
    for (const who of ["admin", "principal", "cashier"]) {
      const r = await request(app).get("/api/search?q=aarav").set(as(who));
      expect(r.status).toBe(200);
      expect(r.body.students).toEqual([
        {
          id: "s1",
          name: "Aarav Sharma",
          admissionNo: "10",
          classKey: "5th",
          section: "A",
        },
      ]);
      expect(r.body.receipts).toEqual([
        {
          id: "r1",
          number: "2026-27/S-0001",
          studentName: "Aarav Sharma",
          totalPaise: 150000,
          status: "valid",
        },
      ]);
      expect(JSON.stringify(r.body)).not.toMatch(/9876543210|Secret lane/);
    }
    // tenant comes from the signed-in user, only active students, small page
    expect(studentList.mock.calls[0][0]).toMatchObject({
      tenantId: TENANT,
      q: "aarav",
      status: "active",
      pageSize: 6,
    });
    expect(receiptList.mock.calls[0][0]).toMatchObject({
      tenantId: TENANT,
      q: "aarav",
      pageSize: 5,
    });
  });
  it("needs sign-in and a search of at least 2 letters", async () => {
    const { app } = build();
    expect((await request(app).get("/api/search?q=aarav")).status).toBe(401);
    const short = await request(app).get("/api/search?q=a").set(as("admin"));
    expect(short.status).toBe(400);
  });
});
