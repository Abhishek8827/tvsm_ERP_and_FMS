import mongoose from "mongoose";
import { registerGlobalPlugins } from "../db.js";
import { isCustomHead } from "@erp/shared";
import { sessionLockPlugin } from "../services/sessionLock.js";

// The tenantId plugin must be registered BEFORE a model is compiled.
registerGlobalPlugins();

/**
 * One amount a student owes (e.g. "tuition for June 2026"). Written once when the fee plan is
 * posted and never edited. Payments, concessions and reversals (Step 4+) are stored as separate
 * entries that point at a charge, so the history can always be explained (rule 9).
 * The unique index makes posting the plan again harmless: nothing is duplicated (rule 5).
 */
const chargeSchema = new mongoose.Schema(
  {
    studentId: { type: mongoose.Schema.Types.ObjectId, required: true },
    fy: { type: String, required: true },
    head: {
      type: String,
      // old_fees / transport_old: unpaid amounts brought from before this system (Excel import).
      // x_...: a monthly head the school added itself (Fee Structure, "Extra fee heads").
      validate: {
        validator: (v) =>
          [
            "tuition",
            "transport",
            "admission",
            "form",
            "old_fees",
            "transport_old",
          ].includes(v) || isCustomHead(v),
        message: "Unknown fee head",
      },
      required: true,
    },
    period: { type: String, required: true }, // '2026-06', 'once' or 'opening' (old fees)
    dueDate: { type: String, required: true }, // IST date 'YYYY-MM-DD'
    amountPaise: { type: Number, required: true, min: 1 },
    // Set only on an Old Fee written by a session close: where it came from. The index below lets
    // the database itself refuse to carry the same student's same head forward twice.
    carry: {
      type: new mongoose.Schema(
        { fromFy: String, closeId: String },
        { _id: false },
      ),
    },
  },
  { timestamps: true },
);

chargeSchema.index(
  { tenantId: 1, studentId: 1, fy: 1, head: 1, period: 1 },
  { unique: true },
);
chargeSchema.index(
  { tenantId: 1, studentId: 1, head: 1, "carry.fromFy": 1 },
  {
    unique: true,
    partialFilterExpression: { "carry.fromFy": { $type: "string" } },
  },
);
chargeSchema.index({ tenantId: 1, dueDate: 1 }); // "who is overdue" reports

// Closed sessions are read-only: the hook refuses any write to a record of a closed year.
chargeSchema.plugin(sessionLockPlugin, {
  fyOf: (o) => (typeof o.fy === "string" ? o.fy : undefined),
  fields: ["tenantId", "fy"],
});

export const Charge =
  mongoose.models.Charge ?? mongoose.model("Charge", chargeSchema);
