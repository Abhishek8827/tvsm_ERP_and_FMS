import { ClassTeacher } from "../models/ClassTeacher.js";
import { AppError } from "../utils/errors.js";

/** Class teachers per section. One section, one teacher; one staff member, one section. */
export function makeClassTeacherStore() {
  return {
    list: (tenantId) => ClassTeacher.find({ tenantId }).lean(),
    forEmployee: (tenantId, employeeId) =>
      ClassTeacher.findOne({ tenantId, employeeId }).lean(),
    /** Make this staff member the class teacher of the section (replacing the one there now). */
    async assign({ tenantId, classKey, section, employeeId, userName }) {
      const elsewhere = await ClassTeacher.findOne({
        tenantId,
        employeeId,
        $or: [{ classKey: { $ne: classKey } }, { section: { $ne: section } }],
      }).lean();
      if (elsewhere)
        throw new AppError(
          "TEACHER_ALREADY_ASSIGNED",
          409,
          "This teacher is already the class teacher of another section. Remove that first.",
        );
      try {
        return await ClassTeacher.findOneAndUpdate(
          { tenantId, classKey, section },
          { $set: { employeeId, changedByName: userName } },
          { upsert: true, returnDocument: "after" },
        ).lean();
      } catch (err) {
        if (err?.code === 11000)
          throw new AppError(
            "TEACHER_ALREADY_ASSIGNED",
            409,
            "This teacher is already the class teacher of another section. Remove that first.",
          );
        throw err;
      }
    },
    async clear({ tenantId, classKey, section }) {
      const res = await ClassTeacher.deleteOne({ tenantId, classKey, section });
      return res.deletedCount > 0;
    },
  };
}
