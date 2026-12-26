import mongoose from "mongoose";
import { registerGlobalPlugins } from "../db.js";
import { sessionLockPlugin } from "../services/sessionLock.js";

registerGlobalPlugins();

/**
 * A refund received: the payee gave back money from one payment of a voucher. Immutable; a refund is
 * never edited or deleted. Its money effect is one ledger entry of type payment_refund.
 */
const refundSchema = new mongoose.Schema(
  {
    fy: { type: String, required: true },
    seq: { type: Number, required: true },
    voucherId: { type: mongoose.Schema.Types.ObjectId, required: true },
    voucherNumber: { type: String, required: true },
    paymentId: { type: mongoose.Schema.Types.ObjectId, required: true },
    date: { type: String, required: true },
    mode: { type: String, enum: ["cash", "bank"], required: true },
    bankId: { type: String },
    bankName: { type: String },
    amountPaise: { type: Number, required: true, min: 1 },
    reason: { type: String, required: true },
    returnedBy: { type: String, default: "" }, // who handed the money back
    idempotencyKey: { type: String, required: true },
    createdBy: { type: String, required: true },
    createdByName: { type: String },
    createdAt: { type: Date, default: () => new Date() },
  },
  { versionKey: false },
);
refundSchema.index({ tenantId: 1, fy: 1, seq: 1 }, { unique: true });
refundSchema.index({ tenantId: 1, voucherId: 1 });
refundSchema.index({ tenantId: 1, paymentId: 1 });
refundSchema.index({ tenantId: 1, idempotencyKey: 1 }, { unique: true });

refundSchema.plugin(sessionLockPlugin, {
  fyOf: (o) => (typeof o.fy === "string" ? o.fy : undefined),
  fields: ["tenantId", "fy"],
  labelOnly: [],
});

export const ExpenseRefund =
  mongoose.models.ExpenseRefund ??
  mongoose.model("ExpenseRefund", refundSchema);
