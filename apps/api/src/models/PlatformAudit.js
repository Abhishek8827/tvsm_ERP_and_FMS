import mongoose from "mongoose";
import { registerGlobalPlugins } from "../db.js";
import { makeImmutable } from "./Immutable.js";

registerGlobalPlugins();

/** What the Owner did to which school. Insert-only, like the school audit log. */
const schema = new mongoose.Schema(
  {
    at: { type: Date, default: () => new Date(), required: true },
    actorUid: String,
    actorName: String,
    action: { type: String, required: true }, // create_school | suspend_school | reactivate_school | reset_admin | create_owner | update_owner | suspend_owner | reactivate_owner | reset_owner_password | delete_owner
    targetTenantId: String,
    detail: mongoose.Schema.Types.Mixed,
  },
  { tenantScope: false },
);
makeImmutable(schema, "Owner audit entries");

export const PlatformAudit =
  mongoose.models.PlatformAudit ?? mongoose.model("PlatformAudit", schema);
