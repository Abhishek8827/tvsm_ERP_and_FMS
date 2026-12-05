import mongoose from "mongoose";
import { STREAMS } from "@erp/shared";
import { registerGlobalPlugins } from "../db.js";

// The tenantId plugin must be registered BEFORE a model is compiled.
registerGlobalPlugins();

/**
 * The Admin's Pass / Fail call for ONE student for the year-end promotion. It is a draft: it can
 * be changed until the promotion is applied. One row per student per year.
 */
export const OUTCOMES = ["promote", "keep", "passed_out", "left_without_tc"];

const schema = new mongoose.Schema(
  {
    fromFy: { type: String, required: true }, // the year that ended, e.g. 2026-27
    studentId: { type: mongoose.Schema.Types.ObjectId, required: true },
    outcome: { type: String, enum: OUTCOMES, required: true },
    // Only when a student goes from class 10 to 11 (or is in 11 without a stream).
    toStream: { type: String, enum: [...STREAMS, null], default: null },
    decidedBy: { type: String },
    decidedByName: { type: String },
  },
  { timestamps: true },
);
schema.index({ tenantId: 1, fromFy: 1, studentId: 1 }, { unique: true });

export const PromotionDecision =
  mongoose.models.PromotionDecision ??
  mongoose.model("PromotionDecision", schema);
