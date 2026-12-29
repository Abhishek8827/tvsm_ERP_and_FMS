import mongoose from "mongoose";
import { registerGlobalPlugins } from "../db.js";

registerGlobalPlugins();

/** Access switches of one school (P1b): the rule keys that are ON. One document per school. */
const schema = new mongoose.Schema(
  {
    enabled: { type: [String], default: [] },
    changedByName: String,
  },
  { timestamps: true },
);
schema.index({ tenantId: 1 }, { unique: true });

export const AccessRules =
  mongoose.models.AccessRules ?? mongoose.model("AccessRules", schema);
