import mongoose from "mongoose";
import { registerGlobalPlugins } from "../db.js";

registerGlobalPlugins();

/**
 * One school session (financial year, April to March), e.g. "2026-27". A session is OPEN until the
 * Admin closes it; a CLOSED session is read-only forever (no reopening). The close summary is kept
 * on the record: how much was carried into the next year as Old Fees, the late fee that was not
 * carried, and a snapshot of the 31 March closing balances, so the year can always be explained.
 */
const summarySchema = new mongoose.Schema(
  {
    students: Number, // students with an unpaid amount that was carried
    schoolCarryPaise: Number,
    transportCarryPaise: Number,
    lateFeeDroppedPaise: Number, // history only: old closed years may hold it; late fees no longer exist
    advanceCarryPaise: Number, // unused advance carried into the next year (not money received)
    advanceStudents: Number,
    carryCharges: Number, // Old Fee charges written into the next year
    // 31 March closing balances (the next year opens with the same figures; no money entry is made)
    balances: {
      cashPaise: Number,
      pettyPaise: Number,
      banks: [{ _id: false, bankId: String, name: String, paise: Number }],
      transportPaise: Number,
    },
  },
  { _id: false },
);

// The close operation in progress / last tried. One closeId per operation; a retry after a failure
// reuses it, so the same work is resumed, never repeated.
const closingSchema = new mongoose.Schema(
  {
    closeId: String,
    stage: { type: String, enum: ["started", "carried", "failed"] },
    startedAt: Date,
    updatedAt: Date,
    startedBy: String,
    startedByName: String,
    carried: Number,
    error: String,
  },
  { _id: false },
);

const sessionSchema = new mongoose.Schema(
  {
    fy: { type: String, required: true, match: /^\d{4}-\d{2}$/ },
    status: {
      type: String,
      enum: ["open", "closed"],
      required: true,
      default: "open",
    },
    closedAt: Date,
    closedBy: String,
    closedByName: String,
    summary: summarySchema,
    closing: closingSchema,
  },
  { timestamps: true },
);
sessionSchema.index({ tenantId: 1, fy: 1 }, { unique: true });

export const SessionYear =
  mongoose.models.SessionYear ?? mongoose.model("SessionYear", sessionSchema);
