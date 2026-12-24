import { Router } from "express";
import { z } from "zod";
import { CLASS_KEYS, resolveClassSetup } from "@erp/shared";
import { requirePermission } from "../middleware/requirePermission.js";
import { recordAudit } from "../services/audit.js";
import { AppError } from "../utils/errors.js";

const body = z
  .object({
    classKey: z.enum(CLASS_KEYS),
    section: z.string().trim().toUpperCase().max(5).default(""),
    employeeId: z
      .string()
      .regex(/^[a-f\d]{24}$/i, "Pick a staff member")
      .nullable(),
  })
  .strict();

const bad = (message) => new AppError("VALIDATION_ERROR", 400, message);

/**
 * Class teacher of each section (P2). Everyone who can see classes reads it; only the Admin sets
 * it. The server checks the class and section exist, and that the person is active teaching staff.
 * One section has one class teacher and one teacher has one section (unique indexes + a clear 409).
 */
export function classTeachersRouter(deps, authenticate) {
  const router = Router();

  router.get(
    "/class-teachers",
    authenticate,
    requirePermission("class.view"),
    async (req, res, next) => {
      try {
        const rows = await deps.classTeacherStore.list(req.user.tenantId);
        const out = [];
        for (const r of rows) {
          const e = await deps.employeeStore.findById(
            req.user.tenantId,
            r.employeeId,
          );
          out.push({
            classKey: r.classKey,
            section: r.section ?? "",
            employeeId: String(r.employeeId),
            employeeName: e?.name ?? null,
            employeeActive: e?.status === "active",
          });
        }
        res.json({ rows: out });
      } catch (err) {
        next(err);
      }
    },
  );

  router.put(
    "/class-teachers",
    authenticate,
    requirePermission("class.manage"),
    async (req, res, next) => {
      try {
        const { classKey, section, employeeId } = body.parse(req.body);
        const tenantId = req.user.tenantId;
        const doc = await deps.classSetupStore.get(tenantId);
        const cls = resolveClassSetup(doc).find((c) => c.key === classKey);
        if (!cls?.enabled) throw bad("This class is not run by the school.");
        if (cls.sections.length > 0 && !cls.sections.includes(section))
          throw bad("Pick one of the sections of this class.");
        if (cls.sections.length === 0 && section !== "")
          throw bad("This class has no sections.");
        const entityId = `${classKey}-${section || "all"}`;
        if (employeeId === null) {
          const removed = await deps.classTeacherStore.clear({
            tenantId,
            classKey,
            section,
          });
          if (removed)
            await recordAudit(deps, req, {
              action: "delete",
              entity: "class_teacher",
              entityId,
              reason: "Class teacher removed",
            });
          return res.json({ classKey, section, employeeId: null });
        }
        const emp = await deps.employeeStore.findById(tenantId, employeeId);
        if (!emp || emp.status !== "active" || emp.group !== "teaching")
          throw bad("Pick an active teaching staff member.");
        await deps.classTeacherStore.assign({
          tenantId,
          classKey,
          section,
          employeeId,
          userName: req.user.name,
        });
        await recordAudit(deps, req, {
          action: "update",
          entity: "class_teacher",
          entityId,
          reason: "Class teacher set",
        });
        res.json({ classKey, section, employeeId });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
