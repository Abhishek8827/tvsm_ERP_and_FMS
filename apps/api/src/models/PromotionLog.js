import mongoose from "mongoose";
import { registerGlobalPlugins } from "../db.js";
import { makeImmutable } from "./Immutable.js";

// The tenantId plugin must be registered BEFORE a model is compiled.
registerGlobalPlugins();

/**
 * What the promotion really did to ONE student: the state before and after. INSERT-ONLY. The
 * unique index is what stops a student being moved twice for the same year, however many times
 * the promotion is run.
 */
const stateSchema = new mongoose.Schema(
  {
    classKey: String,
    section: String,
    stream: String,
    status: String,
    inactiveReason: String,
    isNewAdmission: Boolean,
  },
  { _id: false },
);
const schema = new mongoose.Schema(
  {
    fromFy: { type: String, required: true },
    toFy: { type: String, required: true },
    runId: { type: String, required: true },
    studentId: { type: mongoose.Schema.Types.ObjectId, required: true },
    admissionNo: String,
    name: String,
    outcome: { type: String, required: true },
    before: { type: stateSchema, required: true },
    after: { type: stateSchema, required: true },
    by: String,
    byName: String,
    at: { type: Date, default: () => new Date() },
  },
  { versionKey: false },
);
schema.index({ tenantId: 1, fromFy: 1, studentId: 1 }, { unique: true });
schema.index({ tenantId: 1, fromFy: 1, outcome: 1 });
makeImmutable(schema, "Promotion log entries");

export const PromotionLog =
  mongoose.models.PromotionLog ?? mongoose.model("PromotionLog", schema);
