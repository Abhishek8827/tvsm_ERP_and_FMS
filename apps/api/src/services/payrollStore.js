import mongoose from "mongoose";
import { PayrollAttendance } from "../models/PayrollAttendance.js";
import { CasualLeaveOpening } from "../models/CasualLeaveOpening.js";
import { PayrollEntry } from "../models/PayrollEntry.js";
import { PayrollRun } from "../models/PayrollRun.js";
import { PayrollSettings } from "../models/PayrollSettings.js";

// The upsert filter { tenantId, month } supplies tenantId and month to a new document; tenantId must never be in the update itself.
/** Database work for Staff & Payroll (settings and attendance). Every query carries tenantId. */
export function makePayrollStore() {
  return {
    getSettings: (tenantId, month) =>
      PayrollSettings.findOne({ tenantId, month }).lean(),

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

    getAttendance: (tenantId, month) =>
      PayrollAttendance.findOne({ tenantId, month }).lean(),

    /** Replaces the month's attendance as a whole. */
    saveAttendance: (tenantId, month, data) =>
      PayrollAttendance.findOneAndUpdate(
        { tenantId, month },
        { $set: data },
        { upsert: true, returnDocument: "after" },
      ).lean(),

    // ---- approved leave, advances, extras ----
    listEntries: (tenantId, month) =>
      PayrollEntry.find({ tenantId, month }).sort({ createdAt: 1 }).lean(),

    /** Approved-leave lines of a run of months (for the casual-leave balance carried within a session). */
    listLeaveBetween: (tenantId, fromMonth, toMonth) =>
      PayrollEntry.find({
        tenantId,
        type: "leave",
        month: { $gte: fromMonth, $lte: toMonth },
      })
        .select("employeeId month date")
        .lean(),

    addEntry: async (tenantId, data) =>
      (await PayrollEntry.create({ ...data, tenantId })).toObject(),

    findEntry: (tenantId, id) =>
      mongoose.isValidObjectId(id)
        ? PayrollEntry.findOne({ tenantId, _id: id }).lean()
        : null,

    /**
     * Advance already taken back, per employee, in FINALISED months (not counting `excludeMonth`).
     * Outstanding advance = advance paid by voucher minus this.
     */
    advanceRecovered: async (tenantId, ids, excludeMonth) => {
      const runs = await PayrollRun.find({ tenantId, status: "final" })
        .select("month")
        .lean();
      const months = runs.map((r) => r.month).filter((m) => m !== excludeMonth);
      if (!months.length || !ids.length) return new Map();
      const rows = await PayrollEntry.aggregate([
        {
          $match: {
            tenantId,
            type: "advance",
            month: { $in: months },
            employeeId: {
              $in: ids.map((i) => new mongoose.Types.ObjectId(String(i))),
            },
          },
        },
        { $group: { _id: "$employeeId", paise: { $sum: "$amountPaise" } } },
      ]);
      return new Map(rows.map((r) => [String(r._id), r.paise]));
    },

    deleteEntry: (tenantId, id) =>
      PayrollEntry.deleteOne({ tenantId, _id: id }),

    // ---- casual leave openings ----
    listClOpenings: (tenantId, session) =>
      CasualLeaveOpening.find({ tenantId, session }).lean(),

    setClOpening: (tenantId, employeeId, session, data) =>
      CasualLeaveOpening.findOneAndUpdate(
        { tenantId, employeeId, session },
        { $set: data },
        { upsert: true, returnDocument: "after", runValidators: true },
      ).lean(),

    // ---- finalised months ----
    findFinalRun: (tenantId, month) =>
      PayrollRun.findOne({ tenantId, month, status: "final" }).lean(),

    /** The newest finalised month (the Admin dashboard shows who finalised it). */
    latestFinal: (tenantId) =>
      PayrollRun.findOne({ tenantId, status: "final" })
        .sort({ month: -1 })
        .select("month finalizedAt finalizedByName")
        .lean(),

    /** Saves the snapshot. A second final run for the same month fails with code 11000 (unique index). */
    createRun: async (tenantId, data) =>
      (await PayrollRun.create({ ...data, tenantId })).toObject(),

    markReopened: (tenantId, month, data) =>
      PayrollRun.findOneAndUpdate(
        { tenantId, month, status: "final" },
        { $set: { status: "reopened", ...data } },
        { returnDocument: "after" },
      ).lean(),

    /** Locks (a Date) or unlocks (null) the month's saved attendance. */
    setFinalized: (tenantId, month, when) =>
      PayrollAttendance.updateOne(
        { tenantId, month },
        { $set: { finalizedAt: when } },
      ),
  };
}
