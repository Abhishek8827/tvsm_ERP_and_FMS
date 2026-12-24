import mongoose from "mongoose";
import { CLASS_KEYS } from "@erp/shared";
import { registerGlobalPlugins } from "../db.js";

registerGlobalPlugins();

/**
 * The class teacher of one section (P2). `section` is "" for a class that has no sections.
 * One section has one class teacher, and one staff member is class teacher of one section only:
 * both rules are unique indexes, so two Admins saving at the same moment cannot break them.
 */
const schema = new mongoose.Schema(
  {
    classKey: { type: String, enum: CLASS_KEYS, required: true },
    section: { type: String, default: "", match: /^[A-Z0-9]{0,5}$/ },
    employeeId: { type: mongoose.Schema.Types.ObjectId, required: true },
    changedByName: String,
  },
  { timestamps: true },
);
schema.index({ tenantId: 1, classKey: 1, section: 1 }, { unique: true });
schema.index({ tenantId: 1, employeeId: 1 }, { unique: true });

export const ClassTeacher =
  mongoose.models.ClassTeacher ?? mongoose.model("ClassTeacher", schema);
