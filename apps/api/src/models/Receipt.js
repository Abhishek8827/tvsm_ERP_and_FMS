import mongoose from "mongoose";
import { registerGlobalPlugins } from "../db.js";
import { sessionLockPlugin } from "../services/sessionLock.js";

registerGlobalPlugins();

/**
 * A fee receipt. IMMUTABLE (rule 9): once saved it can never be changed or deleted. A mistake is
 * fixed by a separate, approved cancellation record (Step 8), never by editing the receipt.
 * The student's details are copied in ("snapshot") so an old receipt always prints exactly as it
 * was issued, even if the student's class or address changes later.
 */
const lineSchema = new mongoose.Schema(
  {
    head: { type: String, required: true },
    period: { type: String },
    chargeId: { type: mongoose.Schema.Types.ObjectId },
    amountPaise: { type: Number, required: true, min: 0 },
    note: { type: String },
  },
  { _id: false, tenantScope: false },
);

const paymentSchema = new mongoose.Schema(
  {
    mode: { type: String, enum: ["cash", "upi"], required: true },
    amountPaise: { type: Number, required: true, min: 1 },
    reference: { type: String },
    bankId: { type: String },
    bankName: { type: String },
  },
  { _id: false, tenantScope: false },
);

const receiptSchema = new mongoose.Schema(
  {
    kind: {
      type: String,
      enum: ["school", "transport", "admission"],
      required: true,
    },
    // For kind 'admission' this is the id of the admission FORM (not a student).
    fy: { type: String, required: true },
    seq: { type: Number, required: true },
    number: { type: String, required: true }, // 2026-27/S-2054 or 2026-27/T-0123 (receipts before 2026-11-08: S-FY2026-27/2054)
    studentId: { type: mongoose.Schema.Types.ObjectId, required: true },
    student: {
      admissionNo: String,
      name: String,
      fatherName: String,
      classKey: String,
      section: String,
      address: String,
      contactNo: String,
      village: String,
    },
    lines: { type: [lineSchema], required: true },
    lateFee: {
      calculatedPaise: Number,
      chargedPaise: Number,
      remark: String,
      periods: [String],
    },
    totalPaise: { type: Number, required: true, min: 1 },
    monthLabel: { type: String, default: "" },
    dueAfterPaise: { type: Number, required: true, min: 0 },
    // Split of dueAfterPaise for the printed receipt (older receipts do not have it).
    dueAfterOldPaise: { type: Number, min: 0 },
    dueAfterNewPaise: { type: Number, min: 0 },
    // Advance carried from the last year that covered these fees when the receipt was made
    // (printed as "Advance adjusted"; it is not money received, so it is not in totalPaise).
    advanceAdjustedPaise: { type: Number, min: 0 },
    // 'split' = paid with more than one mode; the money is in `payments` (older receipts have
    // no `payments`, only this single mode / bank).
    // 'prior' = a receipt from before this system whose money was already counted in an earlier
    // closing: it credits the student's fees but is NOT cash or bank money today (see splitsOf).
    mode: {
      type: String,
      enum: ["cash", "upi", "split", "prior"],
      required: true,
    },
    // Imported from the school's old sheet. `importedNo` is the number written on the paper receipt;
    // `seq` is 1,000,000 + that number so it can never meet the live counter.
    imported: { type: Boolean },
    importedNo: { type: Number },
    payments: { type: [paymentSchema], default: undefined },
    reference: { type: String },
    // Which bank account a UPI / QR payment went to (Step 6). Cash has none.
    bankId: { type: String },
    bankName: { type: String },
    cashierId: { type: String, required: true },
    cashierName: { type: String },
    idempotencyKey: { type: String, required: true },
    issuedAt: { type: Date, default: () => new Date(), required: true },
  },
  { timestamps: false, versionKey: false },
);

receiptSchema.index({ tenantId: 1, kind: 1, fy: 1, seq: 1 }, { unique: true });
receiptSchema.index({ tenantId: 1, number: 1 }, { unique: true });
receiptSchema.index({ tenantId: 1, idempotencyKey: 1 }, { unique: true });
receiptSchema.index({ tenantId: 1, studentId: 1, fy: 1 });
receiptSchema.index({ tenantId: 1, issuedAt: -1 });

const BLOCKED = [
  "updateOne",
  "updateMany",
  "findOneAndUpdate",
  "findOneAndReplace",
  "replaceOne",
  "deleteOne",
  "deleteMany",
  "findOneAndDelete",
];
for (const op of BLOCKED) {
  receiptSchema.pre(op, function () {
    throw new Error(`Receipts are immutable: ${op} is not allowed`);
  });
}
receiptSchema.pre("save", function () {
  if (!this.isNew)
    throw new Error(
      "Receipts are immutable: an issued receipt cannot be saved again",
    );
});
receiptSchema.pre("bulkWrite", function (ops) {
  if ((ops ?? []).some((o) => !("insertOne" in o)))
    throw new Error("Receipts are immutable: only inserts are allowed");
});
receiptSchema.pre("deleteOne", { document: true, query: false }, function () {
  throw new Error("Receipts are immutable: delete is not allowed");
});

// Closed sessions are read-only: the hook refuses any write to a record of a closed year.
receiptSchema.plugin(sessionLockPlugin, {
  fyOf: (o) => (typeof o.fy === "string" ? o.fy : undefined),
  fields: ["tenantId", "fy"],
});

export const Receipt =
  mongoose.models.Receipt ?? mongoose.model("Receipt", receiptSchema);
