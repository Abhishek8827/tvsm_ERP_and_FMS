import mongoose from "mongoose";
import { registerGlobalPlugins } from "../db.js";

registerGlobalPlugins();

/** A rebate head made by the Admin (e.g. "Staff child"). It carries the rule: which fee it lowers. */
const rebateHeadSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    nameLower: { type: String, required: true },
    adjustOn: {
      type: String,
      enum: ["oldest", "last", "all"],
      default: "oldest",
    },
    active: { type: Boolean, default: true },
    createdBy: { type: String },
  },
  { timestamps: true },
);
rebateHeadSchema.index({ tenantId: 1, nameLower: 1 }, { unique: true });

export const RebateHead =
  mongoose.models.RebateHead ?? mongoose.model("RebateHead", rebateHeadSchema);
