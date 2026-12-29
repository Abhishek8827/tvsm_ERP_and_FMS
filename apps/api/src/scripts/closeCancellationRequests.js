/**
 * One-time (owner's decision, 2026-12-28): receipt cancellation approval was removed.
 * Every cancellation request still waiting ("requested") is closed ("closed"). The receipts stay
 * valid and are NOT touched; the request records stay as history.
 *   Step 1:  pnpm --filter @erp/api cancellations:close                      (dry run, changes nothing)
 *   Step 2:  take a backup (System Settings > Backup)
 *   Step 3:  pnpm --filter @erp/api cancellations:close -- --apply --backup-taken
 * Safe to run again. Never run it against TVSM production without the owner's go-ahead.
 */
import { loadEnv } from "../config/env.js";
import { connectDb, disconnectDb } from "../db.js";
import { ReceiptCancellation } from "../models/ReceiptCancellation.js";

const env = loadEnv();
const apply = process.argv.includes("--apply");
const backupTaken = process.argv.includes("--backup-taken");
const tenantId = env.DEFAULT_TENANT_ID;

await connectDb(env.MONGODB_URI, env.MONGODB_DB_NAME);
try {
  const waiting = await ReceiptCancellation.countDocuments({
    tenantId,
    status: "requested",
  });
  console.log(`Cancellation requests still waiting: ${waiting}`);
  if (!apply) {
    console.log("Dry run. Nothing changed. Take a backup first, then add");
    console.log("  -- --apply --backup-taken");
  } else if (!backupTaken) {
    console.log("Refused: add --backup-taken to confirm a backup was taken.");
    process.exitCode = 1;
  } else {
    const res = await ReceiptCancellation.updateMany(
      { tenantId, status: "requested" },
      {
        $set: {
          status: "closed",
          decidedAt: new Date(),
          decidedByName: "System",
          decisionNote: "Closed: approval was removed",
        },
      },
    );
    console.log(`Done: ${res.modifiedCount} request(s) closed.`);
  }
} finally {
  await disconnectDb();
}
