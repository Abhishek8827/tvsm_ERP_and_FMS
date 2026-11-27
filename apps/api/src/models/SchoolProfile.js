import mongoose from "mongoose";
import { registerGlobalPlugins } from "../db.js";

registerGlobalPlugins();

/**
 * The school's identity (one document per school): printed on receipts, certificates, reports and
 * the letterhead. `logo` and `signature` are small pictures kept as data URLs (checked on upload:
 * PNG or JPG, size limits, the logo square). A school with no document yet uses the built-in
 * defaults, so nothing changes until the Admin saves a profile.
 */
const schema = new mongoose.Schema(
  {
    name: { type: String, trim: true, maxlength: 120 },
    shortName: { type: String, trim: true, maxlength: 12 },
    addressLine: { type: String, trim: true, maxlength: 160 },
    streetLine: { type: String, trim: true, maxlength: 160 },
    societyLine: { type: String, trim: true, maxlength: 160 },
    registrationNo: { type: String, trim: true, maxlength: 60 },
    affiliationNo: { type: String, trim: true, maxlength: 40 },
    schoolCode: { type: String, trim: true, maxlength: 40 },
    email: { type: String, trim: true, maxlength: 120 },
    mobiles: { type: [String], default: [] },
    principalName: { type: String, trim: true, maxlength: 80 },
    logo: { type: String }, // data:image/png|jpeg;base64,...
    signature: { type: String },
    updatedByName: String,
  },
  { timestamps: true },
);
schema.index({ tenantId: 1 }, { unique: true });

export const SchoolProfile =
  mongoose.models.SchoolProfile ?? mongoose.model("SchoolProfile", schema);
