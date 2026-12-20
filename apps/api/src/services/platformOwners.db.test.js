import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PlatformAudit } from "../models/PlatformAudit.js";
import { PlatformUser } from "../models/PlatformUser.js";
import { User } from "../models/User.js";
import { makePlatformStore } from "./platformStore.js";

/**
 * Real-database test of the Owner accounts: counting active Owners (the last one must stay),
 * finding a school login that uses the same Firebase account, and the Owner-action filter.
 * Skipped, loudly, where no mongod exists.
 */
let repl;
try {
  repl = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
} catch (err) {
  if (process.env.CI) throw err; // in CI a missing database must FAIL, never skip quietly
  console.warn(
    "[platformOwners.db.test] no mongod available, DB tests skipped:",
    err.message,
  );
}
const haveDb = repl !== undefined;
const store = makePlatformStore();

describe.skipIf(!haveDb)("Owner accounts on a real database", () => {
  beforeAll(async () => {
    await mongoose.connect(repl.getUri(), { dbName: "owners_test" });
    await PlatformUser.init();
  });
  afterAll(async () => {
    await mongoose.disconnect();
    await repl.stop();
  });

  it("creates, lists, renames, switches off and deletes an Owner; email is unique", async () => {
    const a = await store.createOwner({
      firebaseUid: "uid-a",
      email: "a@x.com",
      name: "Owner A",
    });
    const b = await store.createOwner({
      firebaseUid: "uid-b",
      email: "b@x.com",
      name: "Owner B",
    });
    expect((await store.listOwners()).map((o) => o.email)).toEqual([
      "a@x.com",
      "b@x.com",
    ]);
    await expect(
      store.createOwner({
        firebaseUid: "uid-c",
        email: "A@x.com",
        name: "Dup",
      }),
    ).rejects.toThrow();
    expect((await store.updateOwner(a._id, { name: "Renamed" })).name).toBe(
      "Renamed",
    );
    expect(await store.countActiveOwners(a._id)).toBe(1);
    await store.updateOwner(b._id, { isActive: false });
    expect(await store.countActiveOwners(a._id)).toBe(0);
    expect(await store.countActiveOwners()).toBe(1);
    expect((await store.findOwnerById(String(b._id))).email).toBe("b@x.com");
    expect(await store.findOwnerById("not-an-id")).toBeNull();
    await store.deleteOwner(b._id);
    expect(await store.findOwnerById(String(b._id))).toBeNull();
    expect(await store.findOwnerByUid("uid-b")).toBeNull();
  });

  it("finds a school login that uses the same Firebase account, in any school", async () => {
    await User.collection.insertOne({
      tenantId: "s-other",
      firebaseUid: "uid-shared",
      email: "school.admin@x.com",
      name: "School Admin",
      role: "admin",
      isActive: true,
    });
    expect((await store.schoolUserByUid("uid-shared")).email).toBe(
      "school.admin@x.com",
    );
    expect(await store.schoolUserByUid("uid-nobody")).toBeNull();
  });

  it("the recent Owner actions list returns only Owner-account actions", async () => {
    await store.audit({ actorName: "A", action: "create_owner" });
    await store.audit({
      actorName: "A",
      action: "suspend_school",
      targetTenantId: "s-x",
    });
    const rows = await store.recentAudit(50, null, ["create_owner"]);
    expect(rows.map((r) => r.action)).toEqual(["create_owner"]);
    expect((await store.recentAudit(50)).length).toBe(2);
    expect(await PlatformAudit.countDocuments()).toBe(2);
  });
});
