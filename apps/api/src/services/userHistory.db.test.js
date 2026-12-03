import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AuditLog } from "../models/AuditLog.js";
import { PettyEntry } from "../models/PettyEntry.js";
import { Receipt } from "../models/Receipt.js";
import { makeUserStore } from "./stores.js";

/**
 * Real-database test of "has this person ever worked here?": an account that did anything is only
 * switched off, never deleted. Skipped, loudly, where no mongod exists.
 */
let repl;
try {
  repl = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
} catch (err) {
  if (process.env.CI) throw err; // in CI a missing database must FAIL, never skip quietly
  console.warn(
    "[userHistory.db.test] no mongod available, DB tests skipped:",
    err.message,
  );
}
const store = makeUserStore();

describe.skipIf(!repl)("userStore.hasHistory", () => {
  beforeAll(async () => {
    await mongoose.connect(repl.getUri(), { dbName: "userhistory" });
  });
  afterAll(async () => {
    await mongoose.disconnect();
    await repl.stop();
  });

  it("is false for a person who only signed in", async () => {
    await AuditLog.collection.insertOne({
      tenantId: "t1",
      userId: "newbie",
      action: "login",
      entity: "session",
      at: new Date(),
    });
    expect(await store.hasHistory("t1", "newbie")).toBe(false);
  });
  it("is true when a record carries the person's id, even with no audit entry", async () => {
    await PettyEntry.collection.insertOne({
      tenantId: "t1",
      createdBy: "clerk",
    });
    expect(await store.hasHistory("t1", "clerk")).toBe(true);
    await Receipt.collection.insertOne({
      tenantId: "t1",
      cashierId: "cashier1",
    });
    expect(await store.hasHistory("t1", "cashier1")).toBe(true);
  });
  it("is true when the audit trail shows real work", async () => {
    await AuditLog.collection.insertOne({
      tenantId: "t1",
      userId: "worker",
      action: "create",
      entity: "student",
      at: new Date(),
    });
    expect(await store.hasHistory("t1", "worker")).toBe(true);
  });
  it("never looks across schools", async () => {
    expect(await store.hasHistory("other-school", "clerk")).toBe(false);
  });
});
