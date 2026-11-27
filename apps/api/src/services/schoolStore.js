import { SchoolProfile } from "../models/SchoolProfile.js";

/** The school profile: one document per school. */
export function makeSchoolStore() {
  return {
    get: (tenantId) => SchoolProfile.findOne({ tenantId }).lean(),
    save: ({ tenantId, fields, user }) =>
      SchoolProfile.findOneAndUpdate(
        { tenantId },
        { $set: { ...fields, updatedByName: user.name } },
        { upsert: true, new: true },
      ).lean(),
    setImage: ({ tenantId, kind, dataUrl, user }) =>
      SchoolProfile.findOneAndUpdate(
        { tenantId },
        { $set: { [kind]: dataUrl, updatedByName: user.name } },
        { upsert: true, new: true },
      ).lean(),
    clearImage: ({ tenantId, kind, user }) =>
      SchoolProfile.findOneAndUpdate(
        { tenantId },
        { $unset: { [kind]: 1 }, $set: { updatedByName: user.name } },
        { new: true },
      ).lean(),
  };
}
