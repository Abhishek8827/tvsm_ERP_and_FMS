import mongoose from "mongoose";
import { registerGlobalPlugins } from "../db.js";

registerGlobalPlugins();

/** Expense heads are made by the Admin on screen. A deactivated head stays on old records. */
const headSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    nameLower: { type: String, required: true },
    active: { type: Boolean, default: true },
    // Salaries / staff advances: a voucher on this head must name an employee and a type (salary or advance).
    staffPayment: { type: Boolean, default: false },
    system: { type: Boolean, default: false }, // made by the system and locked (the "Petty Cash" head)
    // Which system job the head does ('petty' fills the petty fund, 'transport' is the bus account).
    // The job is found by this key, never by the name, so the Admin may rename the head.
    systemKey: { type: String, enum: ["petty", "transport"] },
    createdBy: { type: String },
  },
  { timestamps: true },
);
headSchema.index({ tenantId: 1, nameLower: 1 }, { unique: true });

export const ExpenseHead =
  mongoose.models.ExpenseHead ?? mongoose.model("ExpenseHead", headSchema);
