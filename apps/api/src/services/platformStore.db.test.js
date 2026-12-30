import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { School } from "../models/School.js";
import { SchoolProfile } from "../models/SchoolProfile.js";
import { makePlatformStore } from "./platformStore.js";

/** Real-database test of undoing a school creation that failed halfway. Skipped (loudly) where no mongod can be downloaded; CI runs it. */
let repl;
try {
  repl = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
} catch (err) {
  if (process.env.CI) throw err;
  console.warn(
    "[platformStore.db.test] no mongod available, skipped:",
    err.message,
  );
}
const haveDb = repl !== undefined;
const store = makePlatformStore();

beforeAll(async () => {
  if (!repl) return;
  await mongoose.connect(repl.getUri(), { dbName: "test" });
  await mongoose.syncIndexes();
}, 120_000);
afterAll(async () => {
  if (!repl) return;
  await mongoose.disconnect();
  await repl.stop();
});

describe.skipIf(!haveDb)("discardNewSchool (real database)", () => {
  it("removes only what the failed request created, and never another school", async () => {
    await store.createSchool({
      tenantId: "s-keep",
      schoolId: "keep",
      name: "Keep School",
      createdByName: "Owner",
    });
    await store.createProfile({
      tenantId: "s-keep",
      name: "Keep School",
      affiliationNo: "keep",
      updatedByName: "Owner",
    });
    await store.createSchool({
      tenantId: "s-new",
      schoolId: "new",
      name: "New School",
      createdByName: "Owner",
    });
    await store.createProfile({
      tenantId: "s-new",
      name: "New School",
      affiliationNo: "new",
      updatedByName: "Owner",
    });
    // the request failed after making the school only: the profile is not touched
    await store.discardNewSchool("s-new", { school: true, profile: false });
    expect(await School.countDocuments({ tenantId: "s-new" })).toBe(0);
    expect(await SchoolProfile.countDocuments({ tenantId: "s-new" })).toBe(1);
    // nothing made by this request: nothing removed, other schools stay
    await store.discardNewSchool("s-keep", { school: false, profile: false });
    expect(await School.countDocuments({ tenantId: "s-keep" })).toBe(1);
    expect(await SchoolProfile.countDocuments({ tenantId: "s-keep" })).toBe(1);
    // made both: both go
    await store.discardNewSchool("s-new", { school: false, profile: true });
    expect(await SchoolProfile.countDocuments({ tenantId: "s-new" })).toBe(0);
  });
});
