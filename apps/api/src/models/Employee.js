import { encryptedFields } from "../utils/encryptedFields.js";
import mongoose from "mongoose";
import { registerGlobalPlugins } from "../db.js";
import {
  EMPLOYEE_DOCUMENT_KEYS,
  EMPLOYEE_GROUPS,
  LEFT_REASONS,
} from "@erp/shared";

// The tenantId plugin must be registered BEFORE a model is compiled.
registerGlobalPlugins();

/**
 * One staff member. `empCode` is the e-Time Office employee code: it links the monthly
 * attendance PDF to this record, so it is unique. Nobody is deleted: a leaver gets status "left"
 * with a date and reason and drops out of payroll. The salary lives in EmployeeSalary (history).
 */
const employeeSchema = new mongoose.Schema(
  {
    empCode: { type: String, required: true, trim: true },
    name: { type: String, required: true, trim: true },
    // Lower-case copy of the name so searching stays fast with an index.
    nameLower: { type: String, required: true },
    fatherName: { type: String, trim: true }, // father / husband
    gender: { type: String, enum: ["MALE", "FEMALE", "OTHER"] },
    dateOfBirth: { type: Date },
    phone: { type: String, trim: true },
    address: { type: String, trim: true },
    joiningDate: { type: Date, required: true },
    designation: { type: String, required: true, trim: true },
    group: { type: String, enum: EMPLOYEE_GROUPS, required: true },
    esicApplies: { type: Boolean, default: false },
    aadhaar: { type: String, trim: true }, // full number; Principal only gets it masked
    // No uppercase setter here: it would change the encrypted text. The route already uppercases PAN.
    pan: { type: String, trim: true },
    bankAccount: { type: String, trim: true }, // Admin only
    ifsc: { type: String, trim: true, uppercase: true }, // Admin only
    // Checklist of papers received (keys from EMPLOYEE_DOCUMENTS). No files are stored.
    documents: [{ type: String, enum: EMPLOYEE_DOCUMENT_KEYS }],
    status: { type: String, enum: ["active", "left"], default: "active" },
    leftAt: { type: Date, default: null },
    leftReason: { type: String, enum: [...LEFT_REASONS, null], default: null },
  },
  { timestamps: true },
);

employeeSchema.index({ tenantId: 1, empCode: 1 }, { unique: true });
employeeSchema.index({ tenantId: 1, nameLower: 1 });
employeeSchema.index({ tenantId: 1, status: 1, group: 1 });

employeeSchema.plugin(encryptedFields, {
  fields: ["aadhaar", "pan", "bankAccount"],
});

export const Employee =
  mongoose.models.Employee ?? mongoose.model("Employee", employeeSchema);
