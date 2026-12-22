import { Router } from "express";
import { z } from "zod";
import {
  EMPLOYEE_CLEARABLE,
  clearableShape,
  onlySent,
} from "../utils/patch.js";
import {
  EMPLOYEE_DOCUMENT_KEYS,
  EMPLOYEE_GROUPS,
  LEFT_REASONS,
  maskAadhaar,
  maskPan,
} from "@erp/shared";
import { requirePermission } from "../middleware/requirePermission.js";
import { recordAudit } from "../services/audit.js";
import { AppError, notFound } from "../utils/errors.js";

const listQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  q: z.string().trim().max(60).optional(),
  group: z.enum(EMPLOYEE_GROUPS).optional(),
  status: z.enum(["active", "left"]).optional(),
  sort: z.enum(["name", "empCode", "group", "joiningDate"]).default("name"),
  dir: z.enum(["asc", "desc"]).default("asc"),
});

const text = (max = 100) => z.string().trim().max(max);
const month = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Use a month like 2026-07");
const grossPaise = z
  .number()
  .int("Amount must be in whole paise")
  .min(1, "Salary must be more than 0");

const employeeFields = z.object({
  empCode: text(20).min(1, "e-Time employee code is required"),
  name: text().min(1, "Name is required"),
  fatherName: text().optional(),
  gender: z.enum(["MALE", "FEMALE", "OTHER"]).optional(),
  dateOfBirth: z.coerce.date().optional(),
  phone: z
    .string()
    .trim()
    .regex(/^\d{10}$/, "Phone must be 10 digits")
    .optional(),
  address: text(200).optional(),
  joiningDate: z.coerce.date(),
  designation: text(60).min(1, "Designation is required"),
  group: z.enum(EMPLOYEE_GROUPS),
  esicApplies: z.boolean().default(false),
  aadhaar: z
    .string()
    .trim()
    .regex(/^\d{12}$/, "Aadhaar must be 12 digits")
    .optional(),
  pan: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{5}\d{4}[A-Z]$/, "PAN must look like ABCDE1234F")
    .optional(),
  bankAccount: text(25).optional(),
  ifsc: text(15).optional(),
  documents: z
    .array(z.enum(EMPLOYEE_DOCUMENT_KEYS))
    .max(EMPLOYEE_DOCUMENT_KEYS.length)
    .default([]),
});
const createBody = employeeFields.extend({
  // The first salary line, saved together with the employee.
  grossPaise,
  fromMonth: month,
});
// Status is changed only through /leave and /reactivate, the salary only through /salary.
const patchBody = employeeFields
  .omit({ documents: true })
  .partial()
  .extend({
    documents: z.array(z.enum(EMPLOYEE_DOCUMENT_KEYS)).optional(),
    ...clearableShape(employeeFields.shape, EMPLOYEE_CLEARABLE),
  });
const leaveBody = z.object({
  leftAt: z.coerce.date(),
  reason: z.enum(LEFT_REASONS),
  note: text(200).optional(),
});
const salaryBody = z.object({
  fromMonth: month,
  grossPaise,
  reason: text(200).min(3, "Please give a reason"),
});

// Never put Aadhaar, PAN or bank numbers in the audit log.
const SECRET = new Set(["aadhaar", "pan", "bankAccount", "ifsc"]);

/**
 * Shape sent to the browser. Hiding fields only in the UI is not safe, so the server decides:
 *  - Admin sees everything.
 *  - Principal sees Aadhaar and PAN masked (last 4) and no bank details.
 */
export function shapeEmployee(e, role) {
  const out = {
    id: String(e._id),
    empCode: e.empCode,
    name: e.name,
    fatherName: e.fatherName ?? null,
    gender: e.gender ?? null,
    dateOfBirth: e.dateOfBirth ?? null,
    phone: e.phone ?? null,
    address: e.address ?? null,
    joiningDate: e.joiningDate,
    designation: e.designation,
    group: e.group,
    esicApplies: !!e.esicApplies,
    documents: e.documents ?? [],
    status: e.status,
    leftAt: e.leftAt ?? null,
    leftReason: e.leftReason ?? null,
  };
  if (role === "admin") {
    out.aadhaar = e.aadhaar ?? null;
    out.pan = e.pan ?? null;
    out.bankAccount = e.bankAccount ?? null;
    out.ifsc = e.ifsc ?? null;
  } else {
    out.aadhaar = maskAadhaar(e.aadhaar);
    out.pan = maskPan(e.pan);
  }
  return out;
}

const shapeSalary = (s) => ({
  id: String(s._id),
  fromMonth: s.fromMonth,
  grossPaise: s.grossPaise,
  reason: s.reason ?? null,
  createdByName: s.createdByName ?? null,
  createdAt: s.createdAt ?? null,
});

/** Employees: Admin and Principal can read, only the Admin can change. The Cashier has no access. */
export function employeesRouter(deps, authenticate) {
  const router = Router();
  const read = [authenticate, requirePermission("employee.read")];
  const write = [authenticate, requirePermission("employee.write")];
  const dup = () =>
    new AppError(
      "DUPLICATE",
      409,
      "This e-Time employee code is already used.",
      {
        empCode: "Already used by another employee",
      },
    );

  async function load(req) {
    const e = await deps.employeeStore.findById(
      req.user.tenantId,
      req.params.id,
    );
    if (!e) throw notFound("Employee");
    return e;
  }
  async function detail(req, e) {
    const salary = await deps.employeeStore.listSalary(
      req.user.tenantId,
      e._id,
    );
    return {
      ...shapeEmployee(e, req.user.role),
      salary: salary.map(shapeSalary),
    };
  }

  router.get("/employees", ...read, async (req, res, next) => {
    try {
      const query = listQuery.parse(req.query);
      const { rows, total, counts } = await deps.employeeStore.list({
        tenantId: req.user.tenantId,
        ...query,
      });
      res.json({
        page: query.page,
        pageSize: query.pageSize,
        total,
        counts,
        rows: rows.map((e) => shapeEmployee(e, req.user.role)),
      });
    } catch (err) {
      next(err);
    }
  });

  router.get("/employees/:id", ...read, async (req, res, next) => {
    try {
      res.json(await detail(req, await load(req)));
    } catch (err) {
      next(err);
    }
  });

  router.post("/employees", ...write, async (req, res, next) => {
    try {
      const {
        grossPaise: gross,
        fromMonth,
        ...data
      } = createBody.parse(req.body);
      let created;
      try {
        created = await deps.employeeStore.create(req.user.tenantId, data, {
          fromMonth,
          grossPaise: gross,
          reason: "Joining salary",
          createdBy: String(req.user.id),
          createdByName: req.user.name,
        });
      } catch (err) {
        if (err?.code === 11000) throw dup();
        throw err;
      }
      await recordAudit(deps, req, {
        action: "create",
        entity: "employee",
        entityId: String(created._id),
        newValue: {
          empCode: created.empCode,
          name: created.name,
          group: created.group,
          grossPaise: gross,
          fromMonth,
        },
      });
      res.status(201).json(await detail(req, created));
    } catch (err) {
      next(err);
    }
  });

  router.patch("/employees/:id", ...write, async (req, res, next) => {
    try {
      const data = onlySent(patchBody.parse(req.body), req.body);
      const before = await load(req);
      let updated;
      try {
        updated = await deps.employeeStore.update(
          req.user.tenantId,
          req.params.id,
          data,
        );
      } catch (err) {
        if (err?.code === 11000) throw dup();
        throw err;
      }
      const changed = Object.keys(data).filter((k) => !SECRET.has(k));
      await recordAudit(deps, req, {
        action: "update",
        entity: "employee",
        entityId: req.params.id,
        oldValue: Object.fromEntries(
          changed.map((k) => [k, before[k] ?? null]),
        ),
        newValue: Object.fromEntries(changed.map((k) => [k, data[k] ?? null])),
      });
      res.json(await detail(req, updated));
    } catch (err) {
      next(err);
    }
  });

  router.post("/employees/:id/leave", ...write, async (req, res, next) => {
    try {
      const { leftAt, reason, note } = leaveBody.parse(req.body);
      const before = await load(req);
      if (before.status === "left")
        throw new AppError(
          "ALREADY_LEFT",
          409,
          "This employee is already marked as left.",
        );
      if (leftAt < new Date(before.joiningDate))
        throw new AppError(
          "VALIDATION_ERROR",
          400,
          "Some fields are invalid.",
          {
            leftAt: "Left date cannot be before the joining date",
          },
        );
      const updated = await deps.employeeStore.update(
        req.user.tenantId,
        req.params.id,
        {
          status: "left",
          leftAt,
          leftReason: reason,
        },
      );
      await recordAudit(deps, req, {
        action: "update",
        entity: "employee",
        entityId: req.params.id,
        oldValue: { status: "active" },
        newValue: { status: "left", leftAt, leftReason: reason },
        reason: note,
      });
      res.json(await detail(req, updated));
    } catch (err) {
      next(err);
    }
  });

  router.post("/employees/:id/reactivate", ...write, async (req, res, next) => {
    try {
      const before = await load(req);
      if (before.status !== "left")
        throw new AppError("NOT_LEFT", 409, "This employee is already active.");
      const updated = await deps.employeeStore.update(
        req.user.tenantId,
        req.params.id,
        {
          status: "active",
          leftAt: null,
          leftReason: null,
        },
      );
      await recordAudit(deps, req, {
        action: "update",
        entity: "employee",
        entityId: req.params.id,
        oldValue: {
          status: "left",
          leftAt: before.leftAt,
          leftReason: before.leftReason,
        },
        newValue: { status: "active" },
      });
      res.json(await detail(req, updated));
    } catch (err) {
      next(err);
    }
  });

  // A raise or a correction = a NEW line. The same month + same amount sent again (double-click,
  // retry) just returns the saved line. The same month with a different amount is refused:
  // history is never overwritten.
  router.post("/employees/:id/salary", ...write, async (req, res, next) => {
    try {
      const body = salaryBody.parse(req.body);
      const e = await load(req);
      const tenantId = req.user.tenantId;
      const existing = await deps.employeeStore.findSalary(
        tenantId,
        e._id,
        body.fromMonth,
      );
      if (existing) {
        if (existing.grossPaise === body.grossPaise)
          return res.status(200).json(shapeSalary(existing));
        throw new AppError(
          "SALARY_MONTH_EXISTS",
          409,
          `A salary line from ${body.fromMonth} already exists. Add a line from a later month instead.`,
          { fromMonth: "Already has a salary line" },
        );
      }
      let line;
      try {
        line = await deps.employeeStore.addSalary(tenantId, e._id, {
          ...body,
          createdBy: String(req.user.id),
          createdByName: req.user.name,
        });
      } catch (err) {
        if (err?.code === 11000)
          throw new AppError(
            "SALARY_MONTH_EXISTS",
            409,
            "A salary line for this month was just added.",
          );
        throw err;
      }
      const all = await deps.employeeStore.listSalary(tenantId, e._id);
      const previous = all
        .filter((s) => s.fromMonth < body.fromMonth)
        .sort((a, b) => b.fromMonth.localeCompare(a.fromMonth))[0];
      await recordAudit(deps, req, {
        action: "create",
        entity: "employee_salary",
        entityId: String(e._id),
        oldValue: { grossPaise: previous?.grossPaise ?? null },
        newValue: { fromMonth: body.fromMonth, grossPaise: body.grossPaise },
        reason: body.reason,
      });
      res.status(201).json(shapeSalary(line));
    } catch (err) {
      next(err);
    }
  });

  return router;
}
