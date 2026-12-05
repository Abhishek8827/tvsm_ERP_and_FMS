import mongoose from "mongoose";
import { registerGlobalPlugins } from "../db.js";

// The tenantId plugin must be registered BEFORE a model is compiled.
registerGlobalPlugins();

/**
 * The state of the year-end promotion for one year: not started, applying, or applied. One row
 * per year (unique), so a second run can only resume the first, never start a parallel one.
 */
const schema = new mongoose.Schema(
  {
    fromFy: { type: String, required: true },
    toFy: { type: String, required: true },
    runId: { type: String, required: true },
    status: {
      type: String,
      enum: ["applying", "applied", "failed"],
      required: true,
    },
    startedBy: String,
    startedByName: String,
    startedAt: Date,
    updatedAt: Date,
    finishedAt: Date,
    counts: {
      promote: { type: Number, default: 0 },
      keep: { type: Number, default: 0 },
      passed_out: { type: Number, default: 0 },
      left_without_tc: { type: Number, default: 0 },
    },
    fees: {
      students: Number,
      posted: Number,
      newCharges: Number,
      skipped: Number,
    },
    error: String,
  },
  { versionKey: false },
);
schema.index({ tenantId: 1, fromFy: 1 }, { unique: true });

export const PromotionRun =
  mongoose.models.PromotionRun ?? mongoose.model("PromotionRun", schema);
