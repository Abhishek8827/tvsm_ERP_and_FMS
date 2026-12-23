import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { makeAccessStore } from "./accessStore.js";

/** Real-database test of the access switches: on, off, no duplicates, and one school never sees another's. */
let repl;
try {
  repl = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
} catch (err) {
  if (process.env.CI) throw err; // in CI a missing database must FAIL, never skip quietly
  console.warn("[accessStore.db.test] no mongod available, DB tests skipped:", err.message); // prettier-ignore
}
const haveDb = repl !== undefined;
beforeAll(async () => {
  if (haveDb) await mongoose.connect(repl.getUri());
});
afterAll(async () => {
  if (haveDb) {
    await mongoose.disconnect();
    await repl.stop();
  }
});

describe.skipIf(!haveDb)("access store (real database)", () => {
  it("switches on and off, never twice, and keeps schools apart", async () => {
    const store = makeAccessStore();
    expect(await store.enabledKeys("a")).toEqual([]);
    await store.setEnabled({ tenantId: "a", key: "cashier.student.write", on: true, userName: "x" }); // prettier-ignore
    await store.setEnabled({ tenantId: "a", key: "cashier.student.write", on: true, userName: "x" }); // prettier-ignore
    expect(await store.enabledKeys("a")).toEqual(["cashier.student.write"]);
    expect(await store.enabledKeys("b")).toEqual([]);
    await store.setEnabled({ tenantId: "a", key: "cashier.student.write", on: false, userName: "x" }); // prettier-ignore
    expect(await store.enabledKeys("a")).toEqual([]);
  });
});
