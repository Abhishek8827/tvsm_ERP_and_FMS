import mongoose from "mongoose";
import { registerGlobalPlugins } from "../db.js";

registerGlobalPlugins();

/** The Owner's own login. Not inside any school (no tenantId), created only by the seed script. */
const schema = new mongoose.Schema(
  {
    firebaseUid: { type: String, required: true, unique: true },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    name: { type: String, required: true, trim: true },
    isActive: { type: Boolean, default: true },
    lastLoginAt: Date,
  },
  { timestamps: true, tenantScope: false },
);

export const PlatformUser =
  mongoose.models.PlatformUser ?? mongoose.model("PlatformUser", schema);
