import { Router } from "express";
import { z } from "zod";
import { STUDENT_CLEARABLE, clearableShape, onlySent } from "../utils/patch.js";
import {
  ADMIN_ONLY_STUDENT_FIELDS,
  CLASS_KEYS,
  STREAMS,
  STREAM_CLASSES,
  getFinancialYear,
  nextFy,
  resolveClassSetup,
  resolveStreamSetup,
} from "@erp/shared";
import { requirePermission } from "../middleware/requirePermission.js";
import { recordAudit } from "../services/audit.js";
import { postPlans } from "../services/feePlan.js";
import { AppError, notFound } from "../utils/errors.js";

const listQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  q: z.string().trim().max(60).optional(),
  classKey: z.enum(CLASS_KEYS).optional(),
  // 'inactive' = anyone who left; the three reasons narrow that down (TC / no TC / passed out).
  status: z
    .enum([
      "active",
      "inactive",
      "left_with_tc",
      "left_without_tc",
      "passed_out",
    ])
    .optional(),
  section: z.string().trim().max(5).optional(),
  // Students who left in this session (e.g. 2026-27).
  leftFy: z
    .string()
    .regex(/^\d{4}-\d{2}$/)
    .optional(),
  // Default order: scholar number, smallest first. Name sorts A to Z.
  sort: z
    .enum(["admissionNo", "name", "class", "section", "address", "status"])
    .default("admissionNo"),
  dir: z.enum(["asc", "desc"]).default("asc"),
});
const bulkDeleteBody = z.object({
  ids: z
    .array(z.string().regex(/^[a-f\d]{24}$/i, "Invalid student id"))
    .min(1)
    .max(100),
  reason: z.string().trim().min(3, "Please give a reason").max(200),
});

const text = (max = 100) => z.string().trim().max(max);
export const studentFields = z.object({
  admissionNo: text(20).min(1, "Admission number is required"),
  name: text().min(1, "Name is required"),
  fatherName: text().optional(),
  motherName: text().optional(),
  classKey: z.enum(CLASS_KEYS),
  stream: z.enum(STREAMS).nullish(),
  section: text(5).optional(),
  gender: z.enum(["MALE", "FEMALE", "OTHER"]).optional(),
  dateOfBirth: z.coerce.date().optional(),
  contactNo: z
    .string()
    .trim()
    .regex(/^\d{10}$/, "Contact must be 10 digits")
    .optional(),
  address: text(200).optional(),
  category: text(10).optional(),
  nationality: text(40).optional(),
  firstAdmissionDate: z.coerce.date().optional(),
  firstAdmissionClass: z.enum(CLASS_KEYS).optional(),
  pen: text(20).optional(),
  aparId: text(20).optional(),
  caste: text().optional(),
  samagraId: text(20).optional(),
  aadhaar: z
    .string()
    .trim()
    .regex(/^\d{12}$/, "Aadhaar must be 12 digits")
    .optional(),
  bankAccount: text(25).optional(),
  ifsc: text(15).optional(),
  formNo: text(30).optional(),
  isNewAdmission: z.boolean().default(false),
  isRTE: z.boolean().default(false),
  // Next-year admission: the session the fees start from. Empty = this session.
  feeStartSession: z
    .string()
    .regex(/^\d{4}-\d{2}$/)
    .nullish(),
  status: z.enum(["active", "inactive"]).default("active"),
  inactiveReason: z
    .enum(["left_with_tc", "left_without_tc", "passed_out"])
    .nullish(),
});

// Editing: only the fields sent are changed, and the listed ones may be sent as null to erase them.
const studentPatch = studentFields
  .partial()
  .extend(clearableShape(studentFields.shape, STUDENT_CLEARABLE));

/**
 * The school's class setup: a student can only join a class the school runs, and when the class has
 * a section list the section must be on it (no list = any section, as before).
 */
export async function assertClassAllowed(
  deps,
  tenantId,
  { classKey, section, stream },
) {
  const doc = await deps.classSetupStore?.get(tenantId);
  if (!doc) return;
  if (stream && !resolveStreamSetup(doc).find((s) => s.key === stream)?.enabled)
    throw new AppError("VALIDATION_ERROR", 400, "Some fields are invalid.", {
      stream: "This stream is not run by the school",
    });
  const c = resolveClassSetup(doc).find((x) => x.key === classKey);
  if (!c?.enabled)
    throw new AppError("VALIDATION_ERROR", 400, "Some fields are invalid.", {
      classKey: "This class is not run by the school",
    });
  if (section && c.sections.length > 0 && !c.sections.includes(section))
    throw new AppError("VALIDATION_ERROR", 400, "Some fields are invalid.", {
      section: `Choose one of: ${c.sections.join(", ")}`,
    });
}

/** Null = billed from this session; else the next session. Nothing further ahead is accepted. */
function feeStartFor(value, fy) {
  if (!value || value <= fy) return null;
  if (value === nextFy(fy)) return value;
  throw new AppError("VALIDATION_ERROR", 400, "Some fields are invalid.", {
    feeStartSession: `Choose ${fy} or ${nextFy(fy)}`,
  });
}

// Cross-field rules shared by create and update.
function checkRules(d) {
  const fields = {};
  if (d.classKey && STREAM_CLASSES.includes(d.classKey) && !d.stream)
    fields.stream = "Stream is required for 11th and 12th";
  if (d.status === "inactive" && !d.inactiveReason)
    fields.inactiveReason =
      "Choose: left with TC, left without TC or passed out";
  if (Object.keys(fields).length)
    throw new AppError(
      "VALIDATION_ERROR",
      400,
      "Some fields are invalid.",
      fields,
    );
}

/**
 * Shape sent to the browser. WHY here: hiding sensitive fields only in the UI is not safe (rule 12).
 *  - Admin sees Aadhaar, bank account and IFSC in full (Admin's decision).
 *  - Principal sees only the last 4 Aadhaar digits. Cashier sees none of these.
 */
export function shapeStudent(s, role) {
  const out = {
    id: String(s._id),
    admissionNo: s.admissionNo,
    name: s.name,
    fatherName: s.fatherName ?? null,
    motherName: s.motherName ?? null,
    classKey: s.classKey,
    stream: s.stream ?? null,
    section: s.section ?? null,
    gender: s.gender ?? null,
    dateOfBirth: s.dateOfBirth ?? null,
    contactNo: s.contactNo ?? null,
    address: s.address ?? null,
    category: s.category ?? null,
    nationality: s.nationality ?? null,
    firstAdmissionDate: s.firstAdmissionDate ?? null,
    firstAdmissionClass: s.firstAdmissionClass ?? null,
    pen: s.pen ?? null,
    aparId: s.aparId ?? null,
    caste: s.caste ?? null,
    samagraId: s.samagraId ?? null,
    formNo: s.formNo ?? null,
    isNewAdmission: !!s.isNewAdmission,
    isRTE: !!s.isRTE,
    feeStartSession: s.feeStartSession ?? null,
    usesTransport: !!s.usesTransport,
    village: s.village ?? null,
    status: s.status,
    inactiveReason: s.inactiveReason ?? null,
    leftAt: s.leftAt ?? null,
    leftFy: s.leftFy ?? null,
  };
  if (role === "admin") {
    out.aadhaar = s.aadhaar ?? null;
    out.bankAccount = s.bankAccount ?? null;
    out.ifsc = s.ifsc ?? null;
  } else if (role === "principal" && s.aadhaar) {
    out.aadhaarLast4 = s.aadhaar.slice(-4);
  }
  return out;
}

/** Students: everyone signed in can read; only Admin can create or edit. */
export function studentsRouter(deps, authenticate) {
  const router = Router();
  const read = [authenticate, requirePermission("student.read")];
  const write = [authenticate, requirePermission("student.write")];
  const del = [authenticate, requirePermission("student.delete")];

  router.get("/students", ...read, async (req, res, next) => {
    try {
      const query = listQuery.parse(req.query);
      const { rows, total, counts, sections } = await deps.studentStore.list({
        tenantId: req.user.tenantId,
        ...query,
      });
      res.json({
        page: query.page,
        pageSize: query.pageSize,
        total,
        counts,
        sections,
        rows: rows.map((s) => shapeStudent(s, req.user.role)),
      });
    } catch (err) {
      next(err);
    }
  });

  // Admin only. PERMANENT delete (Admin decision), so the scholar number becomes free again.
  // One audit entry per student is written BEFORE anything is removed (critical: if the audit
  // cannot be saved, nothing is deleted). Step 4 must also refuse to delete a student who has
  // receipts, because receipts are immutable.
  router.post("/students/bulk-delete", ...del, async (req, res, next) => {
    try {
      const { ids, reason } = bulkDeleteBody.parse(req.body);
      const tenantId = req.user.tenantId;
      const found = await deps.studentStore.findManyByIds(tenantId, ids);
      if (found.length === 0) throw notFound("Students");
      // A student with receipts, rebates or certificates can never be deleted: those records are
      // immutable and would point to nobody. Nothing is deleted at all when any one is blocked,
      // so the Admin sees exactly who to un-tick (or make inactive instead).
      const blocked = await deps.studentStore.recordsBlockingDelete(
        tenantId,
        found.map((s) => s._id),
      );
      if (blocked.size > 0) {
        const lines = found
          .filter((s) => blocked.has(String(s._id)))
          .map(
            (s) =>
              `${s.name} (Sch. ${s.admissionNo}): ${blocked.get(String(s._id)).join(", ")}`,
          );
        const shown = lines.slice(0, 5).join("; ");
        const more = lines.length > 5 ? ` and ${lines.length - 5} more` : "";
        throw new AppError(
          "STUDENT_HAS_RECORDS",
          409,
          `Nothing was deleted. ${lines.length} student(s) already have records that cannot be erased: ${shown}${more}. Un-tick them, or make them inactive instead.`,
        );
      }
      for (const s of found) {
        await recordAudit(
          deps,
          req,
          {
            action: "delete",
            entity: "student",
            entityId: String(s._id),
            oldValue: {
              admissionNo: s.admissionNo,
              name: s.name,
              classKey: s.classKey,
              status: s.status,
            },
            reason,
          },
          { critical: true },
        );
      }
      const foundIds = found.map((s) => s._id);
      await deps.chargeStore.deleteForStudents(tenantId, foundIds);
      const deleted = await deps.studentStore.deleteMany(tenantId, foundIds);
      deps.logger.info(
        { requestId: req.id, deleted },
        "Students permanently deleted",
      );
      res.json({ deleted, requested: ids.length });
    } catch (err) {
      next(err);
    }
  });

  router.get("/students/:id", ...read, async (req, res, next) => {
    try {
      const s = await deps.studentStore.findById(
        req.user.tenantId,
        req.params.id,
      );
      if (!s) throw notFound("Student");
      res.json(shapeStudent(s, req.user.role));
    } catch (err) {
      next(err);
    }
  });

  router.post("/students", ...write, async (req, res, next) => {
    try {
      const data = studentFields.parse(req.body);
      checkRules(data);
      const start = feeStartFor(
        data.feeStartSession,
        getFinancialYear(new Date()),
      );
      if (start) data.feeStartSession = start;
      else delete data.feeStartSession;
      await assertClassAllowed(deps, req.user.tenantId, data);
      let created;
      try {
        created = await deps.studentStore.create(req.user.tenantId, data);
      } catch (err) {
        if (err?.code === 11000)
          throw new AppError(
            "DUPLICATE",
            409,
            "This admission number already exists.",
            {
              admissionNo: "Already used by another student",
            },
          );
        throw err;
      }
      await recordAudit(deps, req, {
        action: "create",
        entity: "student",
        entityId: String(created._id),
        newValue: {
          admissionNo: created.admissionNo,
          name: created.name,
          classKey: created.classKey,
        },
      });
      // WHY: without posted charges the cashier cannot take any payment (pending shows 0).
      // A missing fee chart must not block admission, so the result is reported, not thrown.
      const plan = await postPlans({
        deps,
        tenantId: req.user.tenantId,
        students: [created],
        fy: getFinancialYear(new Date()),
      });
      res
        .status(201)
        .json({ ...shapeStudent(created, req.user.role), feePlan: plan });
    } catch (err) {
      next(err);
    }
  });

  router.patch("/students/:id", ...write, async (req, res, next) => {
    try {
      const parsed = studentPatch.parse(req.body);
      const data = onlySent(parsed, req.body);
      const before = await deps.studentStore.findById(
        req.user.tenantId,
        req.params.id,
      );
      if (!before) throw notFound("Student");
      // Status and the fee start move money and certificates: the Admin only, even when a Cashier
      // has been given student editing through the access switch. A form that sends the same value
      // back is fine; only a real change is refused.
      if (req.user.role !== "admin") {
        const changed = ADMIN_ONLY_STUDENT_FIELDS.filter(
          (k) => k in data && (data[k] ?? null) !== (before[k] ?? null),
        );
        if (changed.length > 0)
          throw new AppError(
            "FORBIDDEN",
            403,
            "Only the Admin can change the status or the fee start of a student.",
          );
      }
      checkRules({ ...before, ...data });
      // Only when the class or section is being changed: other edits never fail on an old class.
      if ("classKey" in data || "section" in data || "stream" in data)
        await assertClassAllowed(deps, req.user.tenantId, {
          classKey: data.classKey ?? before.classKey,
          section: "section" in data ? data.section : before.section,
          stream: "stream" in data ? data.stream : before.stream,
        });
      // The fee start is changed by its own guarded step, never by the plain update below.
      const fy = getFinancialYear(new Date());
      let start; // undefined = not changed
      if ("feeStartSession" in data) {
        const next = feeStartFor(data.feeStartSession, fy);
        const current =
          before.feeStartSession > fy ? before.feeStartSession : null;
        if (next !== current) start = next;
        delete data.feeStartSession;
      }
      // Clearing "inactive" also clears the reason.
      if (data.status === "active") {
        data.inactiveReason = null;
        data.leftAt = null;
        data.leftFy = null;
      } else if (data.status === "inactive" && before.status !== "inactive") {
        const now = new Date();
        data.leftAt = now;
        data.leftFy = getFinancialYear(now);
      }
      let removedCharges = 0;
      if (start !== undefined)
        removedCharges = await deps.studentStore.setFeeStart({
          tenantId: req.user.tenantId,
          id: req.params.id,
          feeStartSession: start,
          fy,
        });
      let updated = await deps.studentStore.update(
        req.user.tenantId,
        req.params.id,
        data,
      );
      // Back to this session: post this year's fees again, as when a student is added.
      if (start === null)
        await postPlans({
          deps,
          tenantId: req.user.tenantId,
          students: [updated],
          fy,
        });
      if (start !== undefined) {
        await recordAudit(
          deps,
          req,
          {
            action: "update",
            entity: "student_fee_start",
            entityId: req.params.id,
            oldValue: { feeStartSession: before.feeStartSession ?? null },
            newValue: { feeStartSession: start, removedCharges },
          },
          { critical: true },
        );
      }
      // Audit stores only which fields changed (no Aadhaar/bank numbers in the log).
      const changed = Object.keys(data).filter(
        (k) => !["aadhaar", "bankAccount"].includes(k),
      );
      await recordAudit(deps, req, {
        action: "update",
        entity: "student",
        entityId: req.params.id,
        oldValue: Object.fromEntries(
          changed.map((k) => [k, before[k] ?? null]),
        ),
        newValue: Object.fromEntries(changed.map((k) => [k, data[k] ?? null])),
      });
      res.json(shapeStudent(updated, req.user.role));
    } catch (err) {
      next(err);
    }
  });

  return router;
}
