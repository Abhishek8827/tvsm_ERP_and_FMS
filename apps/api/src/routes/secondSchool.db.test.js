import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { loadEnv } from "../config/env.js";
import { Student } from "../models/Student.js";
import { User } from "../models/User.js";
import { makePlatformStore } from "../services/platformStore.js";
import { makeSchoolStore } from "../services/schoolStore.js";
import { makeStudentStore, makeUserStore } from "../services/stores.js";
import { createLogger } from "../utils/logger.js";

/**
 * Second-school isolation with the real app and real database stores (test data only). Only
 * Firebase is replaced: the token is "<role>:<tenant>". The first school is the one the server
 * was built for; the second must see nothing of it, and the reverse.
 */
let repl;
try {
  repl = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
} catch (err) {
  if (process.env.CI) throw err; // in CI a missing database must FAIL, never skip quietly
  console.warn(
    "[secondSchool.db.test] no mongod available, DB tests skipped:",
    err.message,
  );
}
const haveDb = repl !== undefined;

const A = "test-school-one";
const B = "test-school-two";
const NAMES = { [A]: "Alpha Test School", [B]: "Beta Test School" };

const env = loadEnv({
  MONGODB_URI: "mongodb://unused",
  NODE_ENV: "test",
  DEFAULT_TENANT_ID: A,
});
const platformStore = makePlatformStore();
const app = createApp(env, createLogger("silent"), {
  verifyToken: async (t) => {
    const [role, tenantId] = t.split(":");
    return { uid: `${role}-${tenantId}`, role, tenantId };
  },
  userStore: makeUserStore(),
  platformStore,
  schoolStore: makeSchoolStore(),
  studentStore: makeStudentStore(),
});
const get = (path, tenant) =>
  request(app)
    .get(`/api${path}`)
    .set("Authorization", `Bearer admin:${tenant}`);

describe.skipIf(!haveDb)("a second school sees only itself", () => {
  const ids = {};
  beforeAll(async () => {
    await mongoose.connect(repl.getUri(), { dbName: "iso" });
    for (const [i, tenantId] of [A, B].entries()) {
      await platformStore.createSchool({
        tenantId,
        schoolId: `TEST-${i + 1}`,
        name: NAMES[tenantId],
        createdByName: "test",
      });
      await platformStore.createProfile({
        tenantId,
        name: NAMES[tenantId],
        affiliationNo: `TEST-${i + 1}`,
        updatedByName: "test",
      });
      await User.create({
        tenantId,
        firebaseUid: `admin-${tenantId}`,
        email: `admin@${tenantId}.test`,
        name: `Admin of ${NAMES[tenantId]}`,
        role: "admin",
        isActive: true,
      });
      // The same scholar number in both schools is allowed: it is unique per school only.
      const student = await Student.create({
        tenantId,
        admissionNo: "1",
        name: `Child of ${NAMES[tenantId]}`,
        nameLower: `child of ${NAMES[tenantId].toLowerCase()}`,
        classKey: "1",
        section: "A",
        status: "active",
      });
      ids[tenantId] = String(student._id);
    }
  }, 120_000);
  afterAll(async () => {
    await mongoose.disconnect();
    await repl.stop();
  });

  for (const [own, other] of [
    [A, B],
    [B, A],
  ]) {
    it(`${own} gets its own name, students and users, and none of the other's`, async () => {
      const school = await get("/school", own);
      expect(school.status).toBe(200);
      expect(school.body.name).toBe(NAMES[own]);

      const students = await get("/students", own);
      expect(students.status).toBe(200);
      expect(students.body.rows.map((s) => s.name)).toEqual([
        `Child of ${NAMES[own]}`,
      ]);

      const users = await get("/users", own);
      expect(users.status).toBe(200);

      for (const res of [school, students, users])
        expect(JSON.stringify(res.body)).not.toContain(NAMES[other]);

      expect((await get(`/students/${ids[own]}`, own)).status).toBe(200);
      expect((await get(`/students/${ids[other]}`, own)).status).toBe(404);
    });
  }

  it("the second school never shows TVSM's details", async () => {
    const res = await get("/school", B);
    expect(JSON.stringify(res.body)).not.toMatch(/thakur|tvsm|nepanagar/i);
  });
});
