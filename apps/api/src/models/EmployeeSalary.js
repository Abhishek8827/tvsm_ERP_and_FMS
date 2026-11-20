import mongoose from "mongoose";
import { registerGlobalPlugins } from "../db.js";
import { makeImmutable } from "./Immutable.js";

registerGlobalPlugins();

/**
 * One line of an employee's salary history: "from this month on, gross is X". A raise (or a
 * correction) is a NEW line; old lines are never edited or deleted (insert-only), so any past
 * payroll month can always be worked out again. Money is integer paise.
 */
const schema = new mongoose.Schema(
  {
    employeeId: { type: mongoose.Schema.Types.ObjectId, required: true },
    fromMonth: {
      type: String,
      required: true,
      match: /^\d{4}-(0[1-9]|1[0-2])$/,
    },
    grossPaise: {
      type: Number,
      required: true,
      min: 1,
      validate: Number.isInteger,
    },
    reason: { type: String, trim: true },
    createdBy: { type: String },
    createdByName: { type: String },
  },
  { timestamps: true },
);

// One line per employee per month: also what makes a double-click or retry harmless.
schema.index({ tenantId: 1, employeeId: 1, fromMonth: 1 }, { unique: true });
makeImmutable(schema, "Salary history lines");

export const EmployeeSalary =
  mongoose.models.EmployeeSalary ?? mongoose.model("EmployeeSalary", schema);
