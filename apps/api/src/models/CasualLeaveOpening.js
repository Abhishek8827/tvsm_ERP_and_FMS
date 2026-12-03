import mongoose from "mongoose";
import { registerGlobalPlugins } from "../db.js";

registerGlobalPlugins();

/**
 * Casual leave (CL) an employee already has when a session (April to March) starts, typed by the
 * Admin. From it, one CL is added each month and unused CL carries on within the session.
 */
const schema = new mongoose.Schema(
  {
    employeeId: { type: mongoose.Schema.Types.ObjectId, required: true },
    session: { type: String, required: true, match: /^\d{4}-\d{2}$/ }, // "2026-27"
    openingDays: {
      type: Number,
      required: true,
      min: 0,
      max: 60,
      validate: Number.isInteger,
    },
    updatedByName: String,
  },
  { timestamps: true },
);
schema.index({ tenantId: 1, employeeId: 1, session: 1 }, { unique: true });

export const CasualLeaveOpening =
  mongoose.models.CasualLeaveOpening ??
  mongoose.model("CasualLeaveOpening", schema);
