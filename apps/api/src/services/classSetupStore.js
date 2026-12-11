import { ClassSetup } from "../models/ClassSetup.js";
import { Student } from "../models/Student.js";

export function makeClassSetupStore() {
  return {
    get: (tenantId) => ClassSetup.findOne({ tenantId }).lean(),
    save: (tenantId, classes, userName) =>
      ClassSetup.findOneAndUpdate(
        { tenantId },
        { $set: { classes, updatedByName: userName } },
        { upsert: true, new: true, setDefaultsOnInsert: true },
      ).lean(),
    /** Active students per class and per class + section: [{ classKey, section, count }]. */
    async usage(tenantId) {
      const rows = await Student.aggregate([
        { $match: { tenantId, status: "active" } },
        {
          $group: {
            _id: { classKey: "$classKey", section: "$section" },
            count: { $sum: 1 },
          },
        },
      ]);
      return rows.map((r) => ({
        classKey: r._id.classKey,
        section: r._id.section ?? null,
        count: r.count,
      }));
    },
  };
}
