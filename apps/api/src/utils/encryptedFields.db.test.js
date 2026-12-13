import { MongoMemoryReplSet } from "mongodb-memory-server";
import mongoose from "mongoose";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Employee } from "../models/Employee.js";
import { Student } from "../models/Student.js";
import {
  configureFieldCrypto,
  decryptValue,
  isEncrypted,
} from "./fieldCrypto.js";

/**
 * Real-database proof that Aadhaar, PAN and bank numbers are stored encrypted and still read back
 * as the real number. Skipped where no mongod can be downloaded; in CI a missing database fails.
 */
let repl;
try {
  repl = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
} catch (err) {
  if (process.env.CI) throw err; // in CI a missing database must FAIL, never skip quietly
  console.warn(
    "[encryptedFields.db.test] no mongod available, DB tests skipped:",
    err.message,
  );
}
const haveDb = repl !== undefined;
const raw = (model, filter) => model.collection.findOne(filter);
const base = {
  tenantId: "t1",
  classKey: "5",
  name: "Asha",
  nameLower: "asha",
};

describe.skipIf(!haveDb)("encrypted fields on a real database", () => {
  beforeAll(async () => {
    await mongoose.connect(repl.getUri(), { dbName: "enc_test" });
    configureFieldCrypto({
      FIELD_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
    });
    await Student.init();
  });
  afterAll(async () => {
    configureFieldCrypto({});
    await mongoose.disconnect();
    await repl?.stop();
  });

  it("create: stored encrypted, returned plain", async () => {
    const made = await Student.create({
      ...base,
      admissionNo: "1",
      aadhaar: "123412341234",
      bankAccount: "5555",
    });
    expect(made.toObject().aadhaar).toBe("123412341234");
    const stored = await raw(Student, { _id: made._id });
    expect(isEncrypted(stored.aadhaar)).toBe(true);
    expect(JSON.stringify(stored)).not.toContain("123412341234");
    expect(decryptValue(stored.bankAccount)).toBe("5555");
    const lean = await Student.findOne({
      tenantId: "t1",
      _id: made._id,
    }).lean();
    expect(lean.aadhaar).toBe("123412341234");
  });
  it("insertMany (the Excel import path) encrypts too", async () => {
    const [a] = await Student.insertMany([
      { ...base, admissionNo: "2", aadhaar: "999988887777" },
    ]);
    expect(isEncrypted((await raw(Student, { _id: a._id })).aadhaar)).toBe(
      true,
    );
    expect(
      (await Student.findOne({ tenantId: "t1", _id: a._id }).lean()).aadhaar,
    ).toBe("999988887777");
  });
  it("update: new value is encrypted; erasing removes it", async () => {
    const made = await Student.create({
      ...base,
      admissionNo: "3",
      aadhaar: "111122223333",
    });
    const up = await Student.findOneAndUpdate(
      { tenantId: "t1", _id: made._id },
      { $set: { aadhaar: "444455556666" } },
      { returnDocument: "after" },
    ).lean();
    expect(up.aadhaar).toBe("444455556666");
    expect(isEncrypted((await raw(Student, { _id: made._id })).aadhaar)).toBe(
      true,
    );
    await Student.findOneAndUpdate(
      { tenantId: "t1", _id: made._id },
      { $unset: { aadhaar: "" } },
    );
    expect((await raw(Student, { _id: made._id })).aadhaar).toBeUndefined();
  });
  it("employees: Aadhaar, PAN and bank number are encrypted", async () => {
    const e = await Employee.create({
      tenantId: "t1",
      empCode: "E1",
      name: "Ravi",
      nameLower: "ravi",
      joiningDate: new Date(),
      designation: "Teacher",
      group: "teaching",
      aadhaar: "123412341234",
      pan: "ABCDE1234F",
      bankAccount: "777",
    });
    const stored = await raw(Employee, { _id: e._id });
    for (const f of ["aadhaar", "pan", "bankAccount"])
      expect(isEncrypted(stored[f])).toBe(true);
    const back = await Employee.findOne({ tenantId: "t1", _id: e._id }).lean();
    expect([back.aadhaar, back.pan, back.bankAccount]).toEqual([
      "123412341234",
      "ABCDE1234F",
      "777",
    ]);
  });
});
