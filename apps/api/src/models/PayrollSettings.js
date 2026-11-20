import mongoose from "mongoose";
import { registerGlobalPlugins } from "../db.js";
import { EMPLOYEE_GROUPS } from "@erp/shared";

registerGlobalPlugins();

const timing = {
  _id: false,
  reportTime: { type: String, required: true },
  lcGraceMinutes: { type: Number, required: true },
  halfDayLateMinutes: { type: Number, required: true },
  leaveTime: { type: String, required: true },
};
const dated = (extra) => [
  { _id: false, date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ }, [extra]: { type: String, trim: true } },
]; // prettier-ignore

/**
 * Payroll settings of ONE month (the Admin keeps them month by month): timings for each of the
 * five staff groups, the holidays, the relaxation days (e.g. a power-cut day: no LC / half day
 * that day) and the days on which a missed punch is excused.
 */
const schema = new mongoose.Schema(
  {
    month: { type: String, required: true, match: /^\d{4}-(0[1-9]|1[0-2])$/ },
    timings: Object.fromEntries(EMPLOYEE_GROUPS.map((g) => [g, timing])),
    holidays: dated("name"),
    relaxationDays: dated("note"),
    missedPunchRelaxationDays: dated("note"),
    updatedBy: String,
    updatedByName: String,
  },
  { timestamps: true },
);
schema.index({ tenantId: 1, month: 1 }, { unique: true });

export const PayrollSettings =
  mongoose.models.PayrollSettings ?? mongoose.model("PayrollSettings", schema);
