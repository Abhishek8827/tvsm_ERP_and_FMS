import mongoose from "mongoose";
import { registerGlobalPlugins } from "../db.js";
import { ROLES } from "@erp/shared";

// The tenantId plugin must be registered BEFORE a model is compiled.
registerGlobalPlugins();

/**
 * Application user. The DATABASE role is the source of truth; the Firebase custom claim is only
 * a hint that must match it (see middleware/authenticate.js). One role per account (decision).
 * Soft delete only (rule 18): a leaver is deactivated, never removed.
 */
const userSchema = new mongoose.Schema(
  {
    firebaseUid: { type: String, required: true },
    email: { type: String, required: true, lowercase: true, trim: true },
    name: { type: String, required: true, trim: true },
    role: { type: String, enum: ROLES, required: true },
    isActive: { type: Boolean, default: true },
    // Profile photo: a small JPEG/PNG/WebP as a data URL (the web page shrinks it first).
    photo: { type: String },
    lastLoginAt: { type: Date },
    // A Teacher login is linked to a staff record (it decides which class they may see).
    employeeId: { type: mongoose.Schema.Types.ObjectId },
  },
  { timestamps: true },
);

userSchema.index({ tenantId: 1, firebaseUid: 1 }, { unique: true });
userSchema.index({ tenantId: 1, email: 1 }, { unique: true });
userSchema.index({ tenantId: 1, role: 1, isActive: 1 });
// One staff member, one login: two Teacher logins cannot share a staff record.
userSchema.index(
  { tenantId: 1, employeeId: 1 },
  { unique: true, partialFilterExpression: { employeeId: { $exists: true } } },
);

export const User = mongoose.models.User ?? mongoose.model("User", userSchema);
