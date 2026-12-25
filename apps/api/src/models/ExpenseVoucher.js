import mongoose from "mongoose";
import { registerGlobalPlugins } from "../db.js";
import { sessionLockPlugin } from "../services/sessionLock.js";

registerGlobalPlugins();

/**
 * School expense voucher (Rs 500 or more). The head never changes. Date, payee and particulars can be
 * edited, and the amount too (Admin only) while nothing is paid or adjusted. There is no reversal or
 * cancel any more; `adjustments` is append-only. Old vouchers may still carry status pending,
 * rejected or cancelled from before P3.
 */
const adjustmentSchema = new mongoose.Schema(
  {
    amountPaise: { type: Number, required: true, min: 1 },
    reason: { type: String, required: true },
    remark: { type: String, required: true },
    by: { type: String },
    byName: { type: String },
    at: { type: Date, default: () => new Date() },
  },
  { _id: false, tenantScope: false },
);
// Who a staff-payment voucher is for. Salary vouchers also name the (finalised) payroll month.
const staffSchema = new mongoose.Schema(
  {
    employeeId: { type: mongoose.Schema.Types.ObjectId, required: true },
    empCode: { type: String },
    employeeName: { type: String, required: true },
    kind: { type: String, enum: ["salary", "advance"], required: true },
    month: { type: String }, // YYYY-MM, salary only
  },
  { _id: false, tenantScope: false },
);
const voucherSchema = new mongoose.Schema(
  {
    fy: { type: String, required: true },
    seq: { type: Number, required: true },
    number: { type: String, required: true },
    date: { type: String, required: true }, // IST date the expense is for, YYYY-MM-DD
    headId: { type: mongoose.Schema.Types.ObjectId, required: true },
    headName: { type: String, required: true },
    payeeName: { type: String, required: true, trim: true },
    particulars: { type: String, required: true, trim: true },
    amountPaise: { type: Number, required: true, min: 1 },
    staff: { type: staffSchema },
    status: {
      type: String,
      enum: ["pending", "approved", "rejected", "cancelled"],
      default: "pending",
      required: true,
    },
    adjustments: { type: [adjustmentSchema], default: [] },
    idempotencyKey: { type: String, required: true }, // a double click never saves twice
    createdBy: { type: String, required: true },
    createdByName: { type: String },
    decidedBy: { type: String },
    decidedByName: { type: String },
    decidedAt: { type: Date },
    rejectionReason: { type: String },
  },
  { timestamps: true },
);
voucherSchema.index({ tenantId: 1, fy: 1, seq: 1 }, { unique: true });
voucherSchema.index({ tenantId: 1, number: 1 }, { unique: true });
voucherSchema.index({ tenantId: 1, status: 1, date: -1 });
voucherSchema.index({ tenantId: 1, date: -1 });
voucherSchema.index(
  { tenantId: 1, "staff.employeeId": 1, "staff.kind": 1, "staff.month": 1 },
  { sparse: true },
);

voucherSchema.index({ tenantId: 1, idempotencyKey: 1 }, { unique: true });

// Closed sessions are read-only: the hook refuses any write to a record of a closed year.
voucherSchema.plugin(sessionLockPlugin, {
  fyOf: (o) => (typeof o.fy === "string" ? o.fy : undefined),
  fields: ["tenantId", "fy"],
  labelOnly: ["headName"],
});

export const ExpenseVoucher =
  mongoose.models.ExpenseVoucher ??
  mongoose.model("ExpenseVoucher", voucherSchema);
