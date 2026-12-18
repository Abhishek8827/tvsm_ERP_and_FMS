import mongoose from "mongoose";
import { registerGlobalPlugins } from "../db.js";
import { makeImmutable } from "./Immutable.js";
import { sessionLockPlugin } from "../services/sessionLock.js";

// The tenantId plugin must be registered BEFORE a model is compiled.
registerGlobalPlugins();

/**
 * Advance a family paid and did not use, carried from a closed year into the next one by the
 * session close. INSERT-ONLY. It is not money received (the cash was counted when it was paid),
 * so it never touches the cashbook. The fee engine reads it as "Advance adjusted" on the oldest
 * unpaid fees of the same module (Old Fees first). `fy` is the year it is used in; `fromFy` is
 * the closed year it came from. `head` is the fee type: tuition, transport, or any_school /
 * any_transport (money left over from a reduced one-time fee).
 */
const schema = new mongoose.Schema(
  {
    studentId: { type: mongoose.Schema.Types.ObjectId, required: true },
    fy: { type: String, required: true },
    fromFy: { type: String, required: true },
    closeId: { type: String },
    head: {
      type: String,
      enum: ["tuition", "transport", "any_school", "any_transport"],
      required: true,
    },
    amountPaise: { type: Number, required: true, min: 1 },
    createdAt: { type: Date, default: () => new Date(), required: true },
  },
  { versionKey: false },
);
// One carry per student, fee type and source year: a retried close cannot double it.
schema.index(
  { tenantId: 1, studentId: 1, fy: 1, fromFy: 1, head: 1 },
  { unique: true },
);
schema.index({ tenantId: 1, fy: 1 });
makeImmutable(schema, "Advance carries");

// Closed sessions are read-only.
schema.plugin(sessionLockPlugin, {
  fyOf: (o) => (typeof o.fy === "string" ? o.fy : undefined),
  fields: ["tenantId", "fy"],
});

export const AdvanceCarry =
  mongoose.models.AdvanceCarry ?? mongoose.model("AdvanceCarry", schema);
