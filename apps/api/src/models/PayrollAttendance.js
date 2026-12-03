import mongoose from "mongoose";
import { registerGlobalPlugins } from "../db.js";

registerGlobalPlugins();

/**
 * The confirmed e-Time Office attendance of ONE month, exactly as read from the PDF (IN, OUT and
 * status of every day). Payroll is calculated from this later and never changes it; a corrected
 * PDF replaces it as a whole (audited) until that month's payroll is finalised.
 */
const day = {
  _id: false,
  day: { type: Number, required: true },
  in: { type: String, default: null },
  out: { type: String, default: null },
  status: { type: String, required: true },
};
const schema = new mongoose.Schema(
  {
    month: { type: String, required: true, match: /^\d{4}-(0[1-9]|1[0-2])$/ },
    fileName: String,
    fileHash: { type: String, required: true },
    employees: [
      {
        _id: false,
        employeeId: { type: mongoose.Schema.Types.ObjectId, required: true },
        empCode: { type: String, required: true },
        name: String,
        group: String,
        header: { type: Object, default: {} },
        days: [day],
      },
    ],
    uploadedBy: String,
    uploadedByName: String,
    finalizedAt: { type: Date, default: null }, // set when this month's payroll is finalised (later phase)
  },
  { timestamps: true },
);
schema.index({ tenantId: 1, month: 1 }, { unique: true });

export const PayrollAttendance =
  mongoose.models.PayrollAttendance ??
  mongoose.model("PayrollAttendance", schema);
