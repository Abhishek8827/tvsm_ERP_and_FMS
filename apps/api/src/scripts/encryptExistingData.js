/**
 * One-time: encrypts the Aadhaar / PAN / bank numbers that are still stored as plain text, for
 * every school. Values already encrypted are skipped, so it is safe to run again.
 *   Needs FIELD_ENCRYPTION_KEY in the environment (see key:generate).
 *   Run:  pnpm --filter @erp/api data:encrypt            (counts only, changes nothing)
 *         pnpm --filter @erp/api data:encrypt -- --apply (does it)
 * Take a backup first (Admin > Backup) before using --apply.
 */
import { loadEnv } from "../config/env.js";
import { connectDb, disconnectDb } from "../db.js";
import { Employee } from "../models/Employee.js";
import { NewAdmission } from "../models/NewAdmission.js";
import { Student } from "../models/Student.js";
import {
  configureFieldCrypto,
  encryptValue,
  fieldCryptoOn,
  isEncrypted,
} from "../utils/fieldCrypto.js";

const TARGETS = [
  [Student, ["aadhaar", "bankAccount"]],
  [Employee, ["aadhaar", "pan", "bankAccount"]],
  [NewAdmission, ["aadhaar"]],
];

const env = loadEnv();
configureFieldCrypto(env);
if (!fieldCryptoOn()) {
  console.error("FIELD_ENCRYPTION_KEY is not set. Nothing was changed.");
  process.exit(1);
}
const apply = process.argv.includes("--apply");

await connectDb(env.MONGODB_URI, env.MONGODB_DB_NAME);
try {
  for (const [model, fields] of TARGETS) {
    let plain = 0;
    let done = 0;
    // The raw collection is used on purpose: it skips the model hooks, which would double-handle values.
    const cursor = model.collection.find(
      {},
      { projection: Object.fromEntries(fields.map((f) => [f, 1])) },
    );
    for await (const doc of cursor) {
      const set = {};
      for (const f of fields) {
        const v = doc[f];
        if (typeof v === "string" && v !== "" && !isEncrypted(v))
          set[f] = encryptValue(v);
      }
      if (!Object.keys(set).length) continue;
      plain += 1;
      if (apply) {
        await model.collection.updateOne({ _id: doc._id }, { $set: set });
        done += 1;
      }
    }
    console.log(
      `${model.modelName}: ${plain} record(s) with plain-text secrets${apply ? `, ${done} encrypted` : ""}`,
    );
  }
  if (!apply) console.log("Dry run. Add  -- --apply  to encrypt them.");
} finally {
  await disconnectDb();
}
