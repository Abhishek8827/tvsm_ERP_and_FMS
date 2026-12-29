import { Router } from "express";
import { z } from "zod";
import {
  TEACHER_EDIT_FIELDS,
  builtinHeadLabel,
  getFinancialYear,
  resolveClassSetup,
} from "@erp/shared";
import { requirePermission } from "../middleware/requirePermission.js";
import { recordAudit } from "../services/audit.js";
import { resolveTeacherScope } from "../services/teacherScope.js";
import { AppError, notFound } from "../utils/errors.js";
import { buildLedger } from "./ledger.js";
import { studentFields } from "./students.js";

const listQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(50),
  q: z.string().trim().max(60).optional(),
  status: z.enum(["active", "inactive"]).default("active"),
  sort: z.enum(["admissionNo", "name"]).default("admissionNo"),
  dir: z.enum(["asc", "desc"]).default("asc"),
});
const feeListQuery = z.object({
  fy: z
    .string()
    .regex(/^\d{4}-\d{2}$/)
    .optional(),
  q: z.string().trim().max(60).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
const CLASS_FEE_CAP = 100; // a class is far smaller; the cap only protects the server
const feesQuery = z.object({
  fy: z
    .string()
    .regex(/^\d{4}-\d{2}$/)
    .optional(),
});
// Only the five allowed fields, nothing else: any other field (class, fees, Aadhaar...) is a 400.
const editBody = studentFields
  .pick(Object.fromEntries(TEACHER_EDIT_FIELDS.map((k) => [k, true])))
  .partial()
  .strict()
  .refine((b) => Object.keys(b).length > 0, "Nothing to change");

/** What a Teacher may see of a student: no date of birth, caste, IDs, bank or transport details. */
const shapeForTeacher = (s) => ({
  id: String(s._id),
  admissionNo: s.admissionNo,
  name: s.name,
  fatherName: s.fatherName ?? null,
  motherName: s.motherName ?? null,
  classKey: s.classKey,
  stream: s.stream ?? null,
  section: s.section ?? null,
  gender: s.gender ?? null,
  contactNo: s.contactNo ?? null,
  address: s.address ?? null,
  status: s.status,
  inactiveReason: s.inactiveReason ?? null,
});

/**
 * The Teacher's own-class screens (docs/ROLES.md section 3). Every route here works out the class
 * on the SERVER from the login (login -> staff record -> class teacher of one section). Nothing
 * about the class is read from the request. A student outside the class is a 404, never a 403, so
 * a Teacher cannot even learn that the student exists.
 */
export function teacherRouter(deps, authenticate) {
  const router = Router();
  const view = [authenticate, requirePermission("teacher.view")];
  const edit = [authenticate, requirePermission("teacher.student.edit")];
  const validId = (id) => /^[a-f\d]{24}$/i.test(String(id));

  const ownStudent = async (req) => {
    const scope = await resolveTeacherScope(deps, req.user);
    if (!scope || !validId(req.params.id)) throw notFound("Student");
    const s = await deps.studentStore.findById(
      req.user.tenantId,
      req.params.id,
      scope,
    );
    if (!s) throw notFound("Student");
    return s;
  };

  router.get("/teacher/class", ...view, async (req, res, next) => {
    try {
      const scope = await resolveTeacherScope(deps, req.user);
      if (!scope) return res.json({ assigned: false });
      const doc = await deps.classSetupStore.get(req.user.tenantId);
      const label =
        resolveClassSetup(doc).find((c) => c.key === scope.classKey)?.label ??
        scope.classKey;
      const { counts } = await deps.studentStore.list({
        tenantId: req.user.tenantId,
        page: 1,
        pageSize: 1,
        sort: "admissionNo",
        dir: "asc",
        scope,
      });
      res.json({
        assigned: true,
        classKey: scope.classKey,
        classLabel: label,
        section: scope.section || null,
        activeStudents: counts.active,
      });
    } catch (err) {
      next(err);
    }
  });

  router.get("/teacher/students", ...view, async (req, res, next) => {
    try {
      const query = listQuery.parse(req.query);
      const scope = await resolveTeacherScope(deps, req.user);
      if (!scope)
        return res.json({
          page: 1,
          pageSize: query.pageSize,
          total: 0,
          rows: [],
        });
      const { rows, total } = await deps.studentStore.list({
        tenantId: req.user.tenantId,
        ...query,
        scope,
      });
      res.json({
        page: query.page,
        pageSize: query.pageSize,
        total,
        rows: rows.map(shapeForTeacher),
      });
    } catch (err) {
      next(err);
    }
  });

  router.get("/teacher/students/:id", ...view, async (req, res, next) => {
    try {
      res.json(shapeForTeacher(await ownStudent(req)));
    } catch (err) {
      next(err);
    }
  });

  // Class-wide fee list, read-only: for each own-class student, billed / paid / due, head by head.
  router.get("/teacher/fees", ...view, async (req, res, next) => {
    try {
      const {
        fy = getFinancialYear(new Date()),
        q,
        page,
        pageSize,
      } = feeListQuery.parse(req.query);
      const scope = await resolveTeacherScope(deps, req.user);
      const empty = { billed: 0, paid: 0, due: 0 };
      if (!scope)
        return res.json({
          fy,
          page,
          pageSize,
          total: 0,
          rows: [],
          classTotals: empty,
          truncated: false,
        });
      const tenantId = req.user.tenantId;
      const { rows: students, total } = await deps.studentStore.list({
        tenantId,
        status: "active",
        sort: "admissionNo",
        dir: "asc",
        page: 1,
        pageSize: CLASS_FEE_CAP,
        scope,
      });
      const all = await Promise.all(
        students.map(async (s) => {
          const ledger = await buildLedger(deps, tenantId, s, {
            fy,
            asOf: undefined,
          });
          const heads = new Map();
          for (const inst of ledger.instalments ?? [])
            for (const it of inst.items) {
              const h = heads.get(it.head) ?? {
                head: it.head,
                label:
                  ledger.headLabels?.[it.head] ??
                  builtinHeadLabel(it.head) ??
                  it.head,
                billed: 0,
                paid: 0,
                due: 0,
              };
              h.billed += it.amount;
              h.paid += it.paid;
              h.due += it.due;
              heads.set(it.head, h);
            }
          return {
            id: String(s._id),
            admissionNo: s.admissionNo,
            name: s.name,
            billed: ledger.totals.billed,
            paid: ledger.totals.paid,
            due: ledger.totals.outstanding,
            heads: [...heads.values()],
          };
        }),
      );
      const sum = (rows, k) => rows.reduce((t, r) => t + r[k], 0);
      const needle = (q ?? "").toLowerCase();
      const matching = needle
        ? all.filter(
            (r) =>
              r.name.toLowerCase().includes(needle) ||
              String(r.admissionNo).toLowerCase().includes(needle),
          )
        : all;
      res.json({
        fy,
        page,
        pageSize,
        total: matching.length,
        rows: matching.slice((page - 1) * pageSize, page * pageSize),
        classTotals: {
          billed: sum(all, "billed"),
          paid: sum(all, "paid"),
          due: sum(all, "due"),
        },
        truncated: total > CLASS_FEE_CAP,
      });
    } catch (err) {
      next(err);
    }
  });

  // Fee amounts of an own-class student, read-only (the same figures the Admin sees).
  router.get("/teacher/students/:id/fees", ...view, async (req, res, next) => {
    try {
      const { fy = getFinancialYear(new Date()) } = feesQuery.parse(req.query);
      const s = await ownStudent(req);
      res.json(
        await buildLedger(deps, req.user.tenantId, s, { fy, asOf: undefined }),
      );
    } catch (err) {
      next(err);
    }
  });

  router.patch("/teacher/students/:id", ...edit, async (req, res, next) => {
    try {
      // A locked field is refused with a clear message, not silently dropped.
      const locked = Object.keys(req.body ?? {}).filter(
        (k) => !TEACHER_EDIT_FIELDS.includes(k),
      );
      if (locked.length > 0)
        throw new AppError(
          "FIELD_LOCKED",
          400,
          `A Teacher cannot change: ${locked.join(", ")}. Ask the Admin.`,
        );
      const data = editBody.parse(req.body);
      await ownStudent(req); // 404 unless this student is in the Teacher's class
      const updated = await deps.studentStore.update(
        req.user.tenantId,
        req.params.id,
        data,
      );
      await recordAudit(deps, req, {
        action: "update",
        entity: "student",
        entityId: req.params.id,
        reason: `Teacher edited: ${Object.keys(data).join(", ")}`, // field names only, never values
      });
      res.json(shapeForTeacher(updated));
    } catch (err) {
      next(err);
    }
  });

  return router;
}
