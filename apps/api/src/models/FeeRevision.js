import mongoose from "mongoose";
import { CUSTOM_HEAD_KEY } from "@erp/shared";
import { registerGlobalPlugins } from "../db.js";
import { makeImmutable } from "./Immutable.js";
import { sessionLockPlugin } from "../services/sessionLock.js";

// The tenantId plugin must be registered BEFORE a model is compiled.
registerGlobalPlugins();

/**
 * Mid-year fee change (Fee Settings). INSERT-ONLY, like the old-fee corrections: the posted charge
 * and every issued receipt stay exactly as they were. The fee the engine uses for that month is
 *   charge amount + sum of the deltas   (see services/feeRevisions.js).
 * deltaPaise > 0: the fee went UP, the extra is due on the month's ORIGINAL due date.
 * deltaPaise < 0: the fee went DOWN, anything already paid above the new fee moves to the next dues.
 * One batch = one Apply click (batchId groups its entries for the audit trail).
 */
const schema = new mongoose.Schema(
  {
    studentId: { type: mongoose.Schema.Types.ObjectId, required: true },
    fy: { type: String, required: true },
    // tuition, transport, admission, form or one of the school's own heads
    head: {
      type: String,
      required: true,
      validate: {
        validator: (h) =>
          ["tuition", "transport", "admission", "form"].includes(h) ||
          CUSTOM_HEAD_KEY.test(h),
        message: "Unknown fee head",
      },
    },
    period: { type: String, required: true }, // '2026-07', or 'once' (admission, form)
    chargeId: { type: mongoose.Schema.Types.ObjectId, required: true },
    dueDate: { type: String, required: true }, // the charge's own (original) due date
    previousPaise: { type: Number, required: true, min: 1 }, // effective fee before this change
    newPaise: { type: Number, required: true, min: 1 },
    deltaPaise: { type: Number, required: true }, // newPaise - previousPaise, never 0
    // 1, 2, 3... per charge. Two Apply clicks at the same moment both compute the same number and
    // the unique index below lets only one of them in (so a fee can never be revised twice).
    seq: { type: Number, required: true, min: 1 },
    batchId: { type: String, required: true },
    reason: { type: String, required: true },
    student: { name: String, admissionNo: String },
    createdBy: { type: String },
    createdByName: { type: String },
    createdAt: { type: Date, default: () => new Date(), required: true },
  },
  { versionKey: false },
);
schema.index({ tenantId: 1, chargeId: 1, seq: 1 }, { unique: true });
schema.index({ tenantId: 1, studentId: 1, fy: 1 });
schema.index({ tenantId: 1, fy: 1, batchId: 1 });
makeImmutable(schema, "Fee revisions");

// Closed sessions are read-only: the hook refuses any write to a record of a closed year.
schema.plugin(sessionLockPlugin, {
  fyOf: (o) => (typeof o.fy === "string" ? o.fy : undefined),
  fields: ["tenantId", "fy"],
});

export const FeeRevision =
  mongoose.models.FeeRevision ?? mongoose.model("FeeRevision", schema);
