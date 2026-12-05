import { EMPLOYEE_CLEARABLE, splitClears } from "../utils/patch.js";
import mongoose from "mongoose";
import { Employee } from "../models/Employee.js";
import { EmployeeSalary } from "../models/EmployeeSalary.js";

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** All database work for Employee Management. Every query carries the tenantId. */
export function makeEmployeeStore() {
  return {
    // Search: employee code, or the name / phone / designation containing the words typed.
    async list({ tenantId, page, pageSize, q, group, status, sort, dir }) {
      const filter = { tenantId };
      if (group) filter.group = group;
      if (status) filter.status = status;
      if (q?.trim()) {
        const words = q.trim().toLowerCase().split(/\s+/).slice(0, 5);
        filter.$and = words.map((w) => {
          const rx = { $regex: escapeRegex(w), $options: "i" };
          return {
            $or: [
              { nameLower: { $regex: escapeRegex(w) } },
              { empCode: rx },
              { phone: rx },
              { designation: rx },
            ],
          };
        });
      }
      const way = dir === "desc" ? -1 : 1;
      const SORTS = {
        name: { nameLower: way, empCode: 1 },
        empCode: { empCode: way },
        group: { group: way, nameLower: 1 },
        joiningDate: { joiningDate: way, nameLower: 1 },
      };
      const [rows, total, counts] = await Promise.all([
        Employee.find(filter)
          .sort(SORTS[sort] ?? SORTS.name)
          .skip((page - 1) * pageSize)
          .limit(pageSize)
          .lean(),
        Employee.countDocuments(filter),
        Employee.aggregate([
          { $match: { tenantId } },
          { $group: { _id: "$status", n: { $sum: 1 } } },
        ]),
      ]);
      const c = Object.fromEntries(counts.map((x) => [x._id, x.n]));
      return {
        rows,
        total,
        counts: { active: c.active ?? 0, left: c.left ?? 0 },
      };
    },

    /** Everyone, light fields only: used to match the PDF's e-Time codes to employees. */
    async allForMatching(tenantId) {
      return Employee.find({ tenantId })
        .select("empCode name group status")
        .lean();
    },

    /** What the payroll review needs: who they are, their group, ESIC flag and dates. */
    async forPayroll(tenantId, ids) {
      return Employee.find({ tenantId, _id: { $in: ids } })
        .select(
          "empCode name group status esicApplies joiningDate leftAt designation bankAccount",
        )
        .lean();
    },

    /** Every salary line of the given employees (the review picks the one in force for the month). */
    async salaryLinesFor(tenantId, ids) {
      return EmployeeSalary.find({ tenantId, employeeId: { $in: ids } })
        .select("employeeId fromMonth grossPaise")
        .lean();
    },

    async findById(tenantId, id) {
      if (!mongoose.isValidObjectId(id)) return null;
      return Employee.findOne({ tenantId, _id: id }).lean();
    },

    /** The employee and the first salary line are saved together or not at all. */
    async create(tenantId, data, salary) {
      const session = await mongoose.startSession();
      try {
        let created;
        await session.withTransaction(async () => {
          const [doc] = await Employee.create(
            [{ ...data, tenantId, nameLower: data.name.toLowerCase() }],
            {
              session,
            },
          );
          await EmployeeSalary.create(
            [{ ...salary, tenantId, employeeId: doc._id }],
            { session },
          );
          created = doc.toObject();
        });
        return created;
      } finally {
        await session.endSession();
      }
    },

    async update(tenantId, id, data) {
      const { set, unset } = splitClears(data, EMPLOYEE_CLEARABLE);
      if (data.name) set.nameLower = data.name.toLowerCase();
      return Employee.findOneAndUpdate(
        { tenantId, _id: id },
        {
          ...(Object.keys(set).length ? { $set: set } : {}),
          ...(Object.keys(unset).length ? { $unset: unset } : {}),
        },
        { returnDocument: "after" },
      ).lean();
    },

    async listSalary(tenantId, employeeId) {
      return EmployeeSalary.find({ tenantId, employeeId })
        .sort({ fromMonth: -1 })
        .lean();
    },

    async findSalary(tenantId, employeeId, fromMonth) {
      return EmployeeSalary.findOne({ tenantId, employeeId, fromMonth }).lean();
    },

    async addSalary(tenantId, employeeId, line) {
      const [doc] = await EmployeeSalary.create([
        { ...line, tenantId, employeeId },
      ]);
      return doc.toObject();
    },
  };
}
