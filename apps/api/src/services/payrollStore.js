import { PayrollAttendance } from "../models/PayrollAttendance.js";
import { PayrollSettings } from "../models/PayrollSettings.js";

// The upsert filter { tenantId, month } supplies tenantId and month to a new document; tenantId must never be in the update itself.
/** Database work for Staff & Payroll (settings and attendance). Every query carries tenantId. */
export function makePayrollStore() {
  return {
    getSettings: (tenantId, month) => PayrollSettings.findOne({ tenantId, month }).lean(),

    /** The newest saved settings of an EARLIER month: new months start from it. */
    latestSettingsBefore: (tenantId, month) =>
      PayrollSettings.findOne({ tenantId, month: { $lt: month } })
        .sort({ month: -1 })
        .lean(),

    saveSettings: (tenantId, month, data) =>
      PayrollSettings.findOneAndUpdate(
        { tenantId, month },
        { $set: data },
        { upsert: true, returnDocument: "after", runValidators: true },
      ).lean(),

    getAttendance: (tenantId, month) => PayrollAttendance.findOne({ tenantId, month }).lean(),

    /** Replaces the month's attendance as a whole. */
    saveAttendance: (tenantId, month, data) =>
      PayrollAttendance.findOneAndUpdate(
        { tenantId, month },
        { $set: data },
        { upsert: true, returnDocument: "after" },
      ).lean(),
  };
}
