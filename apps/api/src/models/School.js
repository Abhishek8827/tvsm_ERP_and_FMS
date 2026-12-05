import mongoose from "mongoose";
import { registerGlobalPlugins } from "../db.js";

registerGlobalPlugins();

/**
 * The platform's list of schools (one document per school), kept by the Owner. NOT inside a
 * school: it opts out of the tenantId plugin on purpose. `tenantId` is the internal key every
 * school document carries; `schoolId` is what people type at sign-in (the school's affiliation
 * number). A suspended school cannot sign in; its data is kept.
 */
const schema = new mongoose.Schema(
  {
    tenantId: { type: String, required: true, unique: true, trim: true },
    schoolId: { type: String, required: true, unique: true, trim: true },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    status: { type: String, enum: ["active", "suspended"], default: "active" },
    suspendedReason: { type: String, trim: true, maxlength: 300 },
    suspendedAt: Date,
    createdByName: { type: String, trim: true },
  },
  { timestamps: true, tenantScope: false },
);

export const School =
  mongoose.models.School ?? mongoose.model("School", schema);
