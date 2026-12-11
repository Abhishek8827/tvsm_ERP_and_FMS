import mongoose from "mongoose";
import { CLASS_KEYS, STREAMS } from "@erp/shared";
import { registerGlobalPlugins } from "../db.js";

registerGlobalPlugins();

/**
 * The school's class setup (one document per school): which of the standard classes (Play Group to
 * 12th) it runs, the name it gives each, and the sections of each class. The database keeps the
 * class KEY everywhere else, so switching a name never touches students, fees or receipts.
 * A school with no document runs every class with the standard names (nothing changes for it).
 */
const classSchema = new mongoose.Schema(
  {
    key: { type: String, enum: CLASS_KEYS, required: true },
    label: { type: String, trim: true, maxlength: 20 }, // missing = the standard name
    enabled: { type: Boolean, default: true },
    sections: {
      type: [{ type: String, match: /^[A-Z0-9]{1,5}$/ }],
      default: [],
    },
  },
  { _id: false, tenantScope: false },
);

const streamSchema = new mongoose.Schema(
  {
    key: { type: String, enum: STREAMS, required: true },
    label: { type: String, trim: true, maxlength: 20 }, // missing = the standard name
    enabled: { type: Boolean, default: true },
  },
  { _id: false, tenantScope: false },
);

const schema = new mongoose.Schema(
  { classes: [classSchema], streams: [streamSchema], updatedByName: String },
  { timestamps: true },
);
schema.index({ tenantId: 1 }, { unique: true });

export const ClassSetup =
  mongoose.models.ClassSetup ?? mongoose.model("ClassSetup", schema);
