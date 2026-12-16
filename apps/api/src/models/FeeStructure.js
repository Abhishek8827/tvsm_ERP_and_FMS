import mongoose from "mongoose";
import { registerGlobalPlugins } from "../db.js";
import {
  CLASS_KEYS,
  CUSTOM_HEAD_KEY,
  CUSTOM_HEAD_RECEIPTS,
  STREAMS,
  STREAM_CLASSES,
} from "@erp/shared";
import { sessionLockPlugin } from "../services/sessionLock.js";

// The tenantId plugin must be registered BEFORE a model is compiled.
registerGlobalPlugins();

/**
 * The fee chart for ONE financial year (e.g. "2026-27"). Admin edits it; amounts are integer
 * paise (rule 1). Fees of a year already billed do not change when the chart is edited later,
 * because charges copy the amount at the time they are posted.
 */
// Sub-documents live inside the fee chart, so they do not carry their own tenantId
// (only the top-level document does). `tenantScope: false` stops the global plugin adding it.
const classFeeSchema = new mongoose.Schema(
  {
    classKey: { type: String, enum: CLASS_KEYS, required: true },
    monthlyTuitionPaise: { type: Number, required: true, min: 0 },
    admissionPaise: { type: Number, required: true, min: 0 },
  },
  { _id: false, tenantScope: false },
);
const villageSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, uppercase: true },
    monthlyPaise: { type: Number, required: true, min: 0 },
  },
  { _id: false, tenantScope: false },
);

// A monthly head the school added itself (see packages/shared/src/customHeads.js).
const customHeadSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, match: CUSTOM_HEAD_KEY },
    label: { type: String, required: true, trim: true, maxlength: 30 },
    receipt: { type: String, enum: CUSTOM_HEAD_RECEIPTS, required: true },
    active: { type: Boolean, default: true },
    fromPeriod: { type: String, match: /^\d{4}-\d{2}$/ }, // first month billed
    months: { type: [String], default: undefined }, // only these months; missing/empty = all
    classAmounts: [
      new mongoose.Schema(
        {
          classKey: { type: String, enum: CLASS_KEYS, required: true },
          monthlyPaise: { type: Number, required: true, min: 0 },
        },
        { _id: false, tenantScope: false },
      ),
    ],
  },
  { _id: false, tenantScope: false },
);

const feeStructureSchema = new mongoose.Schema(
  {
    fy: { type: String, required: true, match: /^\d{4}-\d{2}$/ },
    // A draft is being prepared and bills nobody. Missing = final (locked), so every chart made
    // before drafts existed stays final.
    draft: { type: Boolean, default: undefined },
    finalizedAt: { type: Date },
    finalizedByName: { type: String },
    classFees: [classFeeSchema],
    formFeePaise: { type: Number, required: true, min: 0 },
    villages: [villageSchema],
    customHeads: { type: [customHeadSchema], default: undefined }, // school's own monthly heads
    // 11th / 12th only: the amount a stream pays for a head instead of the class amount.
    // head = tuition (monthly) | admission (once) | an own head's key (monthly).
    // Late fee per unpaid month (school / bus). A month uses the last entry starting on or before it.
    lateFeeRates: {
      type: [
        new mongoose.Schema(
          {
            fromPeriod: {
              type: String,
              match: /^\d{4}-\d{2}$/,
              required: true,
            },
            schoolPaise: { type: Number, min: 0, default: 0 },
            transportPaise: { type: Number, min: 0, default: 0 },
          },
          { _id: false, tenantScope: false },
        ),
      ],
      default: undefined,
    },
    streamFees: {
      type: [
        new mongoose.Schema(
          {
            classKey: { type: String, enum: STREAM_CLASSES, required: true },
            stream: { type: String, enum: STREAMS, required: true },
            head: {
              type: String,
              required: true,
              validate: {
                validator: (h) =>
                  h === "tuition" ||
                  h === "admission" ||
                  CUSTOM_HEAD_KEY.test(h),
                message: "Unknown fee head",
              },
            },
            paise: { type: Number, required: true, min: 0 },
          },
          { _id: false, tenantScope: false },
        ),
      ],
      default: undefined,
    },
    // Name and on/off of the four built-in heads (tuition, transport, admission, form).
    headSettings: { type: mongoose.Schema.Types.Mixed, default: undefined },
    dueDay: { type: Number, default: 10 },
    graceDays: { type: Number, default: 10 },
    // Fee Settings (optional: a chart saved before they existed behaves exactly as before).
    billingMonths: { type: [Number], default: undefined }, // month numbers 1-12; missing = June to March
  },
  { timestamps: true },
);

feeStructureSchema.index({ tenantId: 1, fy: 1 }, { unique: true });

// Closed sessions are read-only: the hook refuses any write to a record of a closed year.
feeStructureSchema.plugin(sessionLockPlugin, {
  fyOf: (o) => (typeof o.fy === "string" ? o.fy : undefined),
  fields: ["tenantId", "fy"],
});

export const FeeStructure =
  mongoose.models.FeeStructure ??
  mongoose.model("FeeStructure", feeStructureSchema);
