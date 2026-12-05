import mongoose from "mongoose";
import { registerGlobalPlugins } from "../db.js";

registerGlobalPlugins();

/**
 * Things the Admin types for one employee in one payroll month:
 *  leave           an APPROVED leave day (date); paperLate = the signed paper came late (1 extra day cut)
 *  missed_punch_ok a day with a missing IN/OUT that has a Principal-signed application (date)
 *  advance         money to take back from this month's pay (amountPaise, note)
 *  extra           money to add to this month's pay (amountPaise, note)
 * A line is removed (audited) while the month is open; it is never edited in place.
 */
export const ENTRY_TYPES = ["leave", "missed_punch_ok", "advance", "extra"];
const schema = new mongoose.Schema(
  {
    month: { type: String, required: true, match: /^\d{4}-(0[1-9]|1[0-2])$/ },
    employeeId: { type: mongoose.Schema.Types.ObjectId, required: true },
    type: { type: String, enum: ENTRY_TYPES, required: true },
    date: { type: String, match: /^\d{4}-\d{2}-\d{2}$/ },
    amountPaise: { type: Number, min: 1, validate: Number.isInteger },
    note: { type: String, trim: true, maxlength: 120, default: "" },
    paperLate: { type: Boolean, default: false },
    createdBy: String,
    createdByName: String,
  },
  { timestamps: true },
);
schema.index({ tenantId: 1, month: 1, employeeId: 1 });
// The same day cannot be entered twice as leave, or twice as a forgiven punch.
schema.index(
  { tenantId: 1, employeeId: 1, type: 1, date: 1 },
  {
    unique: true,
    partialFilterExpression: { type: { $in: ["leave", "missed_punch_ok"] } },
  },
);

export const PayrollEntry =
  mongoose.models.PayrollEntry ?? mongoose.model("PayrollEntry", schema);
