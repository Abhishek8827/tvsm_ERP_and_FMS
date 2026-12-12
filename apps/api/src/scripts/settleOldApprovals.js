/**
 * One-time, after the approval step was removed (Admin does everything directly).
 * Old data from before can still hold work that was waiting for an approval that no longer exists:
 *   - expense vouchers with status "pending"   -> become "approved" (ready to pay), as if the Admin
 *     had approved them. No money moves.
 *   - expense reversals with status "requested" -> become "rejected" ("approvals removed, do it again").
 *     No money moves; the Admin can make the reversal again from the screen.
 * Old receipt cancellation requests need nothing: they are ignored, and the Admin can still cancel
 * that receipt from its page.
 *   Run:  pnpm --filter @erp/api approvals:settle            (shows what it would do)
 *         pnpm --filter @erp/api approvals:settle -- --apply (does it)
 * Safe to run again.
 */
import { loadEnv } from "../config/env.js";
import { connectDb, disconnectDb } from "../db.js";
import { ExpenseReversal } from "../models/ExpenseReversal.js";
import { ExpenseVoucher } from "../models/ExpenseVoucher.js";

const env = loadEnv();
const apply = process.argv.includes("--apply");
const tenantId = env.DEFAULT_TENANT_ID;
const now = new Date();

await connectDb(env.MONGODB_URI, env.MONGODB_DB_NAME);
try {
  const vouchers = await ExpenseVoucher.countDocuments({
    tenantId,
    status: "pending",
  });
  const reversals = await ExpenseReversal.countDocuments({
    tenantId,
    status: "requested",
  });
  console.log(`Vouchers waiting for approval: ${vouchers}`);
  console.log(`Reversals waiting for approval: ${reversals}`);
  if (!apply) console.log("Dry run. Add  -- --apply  to settle them.");
  else {
    const v = await ExpenseVoucher.updateMany(
      { tenantId, status: "pending" },
      {
        $set: {
          status: "approved",
          decidedBy: "system",
          decidedByName: "Admin (approvals removed)",
          decidedAt: now,
        },
      },
    );
    const r = await ExpenseReversal.updateMany(
      { tenantId, status: "requested" },
      {
        $set: {
          status: "rejected",
          decidedBy: "system",
          decidedByName: "System",
          decidedAt: now,
          decisionNote: "Approvals were removed. Reverse it again if needed.",
        },
      },
    );
    console.log(
      `Done: ${v.modifiedCount} voucher(s) approved, ${r.modifiedCount} reversal(s) closed.`,
    );
  }
} finally {
  await disconnectDb();
}
