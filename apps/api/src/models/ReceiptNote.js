import mongoose from "mongoose";
import { registerGlobalPlugins } from "../db.js";
import { makeImmutable } from "./Immutable.js";

registerGlobalPlugins();

/**
 * A correction note on a receipt (owner 2027-01-01). When a wrong receipt is found on a later day
 * it cannot be cancelled, so the Admin writes a note beside it. The receipt and its numbers never
 * change; the note is a separate, insert-only record (never edited or deleted). The audit log
 * records that a note was added, never its text.
 */
const noteSchema = new mongoose.Schema(
  {
    receiptId: { type: mongoose.Schema.Types.ObjectId, required: true },
    studentId: { type: mongoose.Schema.Types.ObjectId, required: true },
    receiptNumber: { type: String, required: true },
    note: { type: String, required: true, trim: true, maxlength: 500 },
    createdBy: { type: String, required: true },
    createdByName: { type: String },
    createdAt: { type: Date, default: () => new Date() },
  },
  { versionKey: false },
);
noteSchema.index({ tenantId: 1, receiptId: 1, createdAt: 1 });

makeImmutable(noteSchema, "Receipt notes");

export const ReceiptNote =
  mongoose.models.ReceiptNote ?? mongoose.model("ReceiptNote", noteSchema);
