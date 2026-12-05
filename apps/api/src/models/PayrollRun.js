import mongoose from "mongoose";
import { registerGlobalPlugins } from "../db.js";

registerGlobalPlugins();

/**
 * A finalised payroll month: the pay of every employee exactly as it was worked out the moment the
 * Admin pressed Finalise. The numbers never change afterwards. Reopening marks the run as reopened
 * (with the reason) and keeps it as history; finalising again makes a new run.
 */
const schema = new mongoose.Schema(
  {
    month: { type: String, required: true, match: /^\d{4}-(0[1-9]|1[0-2])$/ },
    status: { type: String, enum: ["final", "reopened"], default: "final" },
    finalizedAt: { type: Date, required: true },
    finalizedBy: String,
    finalizedByName: String,
    settingsSource: String,
    fileName: String,
    rows: { type: [mongoose.Schema.Types.Mixed], default: [] }, // the review rows, as worked out
    totals: { type: mongoose.Schema.Types.Mixed, default: {} },
    reopenedAt: Date,
    reopenedByName: String,
    reopenReason: String,
  },
  { timestamps: true, minimize: false },
);
schema.index({ tenantId: 1, month: 1, createdAt: -1 });
// Only one FINAL run per month: a double click or a retry can never make two.
schema.index(
  { tenantId: 1, month: 1 },
  { unique: true, partialFilterExpression: { status: "final" } },
);

export const PayrollRun =
  mongoose.models.PayrollRun ?? mongoose.model("PayrollRun", schema);
