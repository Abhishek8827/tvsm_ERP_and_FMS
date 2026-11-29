import { Router } from "express";
import rateLimit from "express-rate-limit";
import { OWNER_SCHOOL_ID } from "@erp/shared";
import { z } from "zod";
import { sharedAccountProblem } from "../services/ownerGuard.js";
import { requireRole } from "../middleware/requireRole.js";
import { AppError, notFound } from "../utils/errors.js";

const password = z.string().min(8, "Password must be at least 8 characters").max(128);
const createBody = z.object({
  name: z.string().trim().min(2, "Enter the school name").max(120),
  schoolId: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{4,20}$/, "School ID: 4 to 20 letters or digits (the affiliation number)")
    .refine((v) => v !== OWNER_SCHOOL_ID, "This School ID is reserved for the Owner"),
  adminName: z.string().trim().min(2, "Enter the Admin's name").max(80),
  adminEmail: z.string().trim().toLowerCase().email("Enter a valid email"),
  password,
});
const statusBody = z
  .object({
    status: z.enum(["active", "suspended"]),
    reason: z.string().trim().max(300).optional(),
  })
  .refine((b) => b.status === "active" || (b.reason && b.reason.length >= 3), {
    message: "Say why the school is being switched off",
    path: ["reason"],
  });
const resetBody = z.object({
  email: z.string().trim().toLowerCase().email(),
  password,
});

const shape = (s) => ({
  tenantId: s.tenantId,
  schoolId: s.schoolId,
  name: s.name,
  status: s.status,
  suspendedReason: s.suspendedReason ?? null,
  suspendedAt: s.suspendedAt ?? null,
  createdAt: s.createdAt ?? null,
  studentCount: s.studentCount ?? 0,
  userCount: s.userCount ?? 0,
  lastLoginAt: s.lastLoginAt ?? null,
});

/**
 * Owner panel API (the platform owner only). Creates schools with their first Admin, switches a
 * school off and on, and resets an Admin's password. It never reads or changes a school's fees,
 * students or salaries: it only counts them for the list. Every action is written to the Owner
 * audit. Passwords are never logged, audited or returned.
 */
export function ownerRouter(deps, authenticate) {
  const router = Router();
  const owner = [authenticate, requireRole("owner")];
  const strict = rateLimit({
    windowMs: 60_000,
    limit: 30,
    standardHeaders: "draft-7",
    legacyHeaders: false,
  });
  const fb = () => {
    if (!deps.firebaseAuth)
      throw new AppError("AUTH_NOT_CONFIGURED", 503, "Sign-in service is not configured.");
    return deps.firebaseAuth;
  };
  const log = (req, action, targetTenantId, detail) =>
    deps.platformStore.audit({
      actorUid: req.user.uid,
      actorName: req.user.name,
      action,
      targetTenantId,
      detail,
    });

  router.get("/owner/schools", strict, ...owner, async (_req, res, next) => {
    try {
      const rows = await deps.platformStore.listSchools();
      res.json({ rows: rows.map(shape) });
    } catch (err) {
      next(err);
    }
  });

  router.get("/owner/audit", strict, ...owner, async (_req, res, next) => {
    try {
      const rows = await deps.platformStore.recentAudit(50);
      res.json({
        rows: rows.map((r) => ({
          at: r.at,
          actorName: r.actorName,
          action: r.action,
          targetTenantId: r.targetTenantId ?? null,
          detail: r.detail ?? null,
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  router.post("/owner/schools", strict, ...owner, async (req, res, next) => {
    try {
      const body = createBody.parse(req.body);
      const auth = fb();
      const store = deps.platformStore;
      if (await store.findBySchoolId(body.schoolId))
        throw new AppError("DUPLICATE", 409, "A school with this School ID already exists.", {
          schoolId: "Already used",
        });
      const tenantId = `s-${body.schoolId.toLowerCase()}`;
      let fbUser;
      try {
        fbUser = await auth.createUser({
          email: body.adminEmail,
          password: body.password,
          displayName: body.adminName,
        });
      } catch (err) {
        if (err?.code === "auth/email-already-exists")
          throw new AppError("DUPLICATE", 409, "This email already has a sign-in account.", {
            adminEmail: "Already used",
          });
        throw err;
      }
      try {
        await auth.setCustomUserClaims(fbUser.uid, { role: "admin", tenantId });
        const school = await store.createSchool({
          tenantId,
          schoolId: body.schoolId,
          name: body.name,
          createdByName: req.user.name,
        });
        await store.createProfile({
          tenantId,
          name: body.name,
          affiliationNo: body.schoolId,
          updatedByName: req.user.name,
        });
        await deps.userStore.create(tenantId, {
          firebaseUid: fbUser.uid,
          email: body.adminEmail,
          name: body.adminName,
          role: "admin",
          isActive: true,
        });
        await log(req, "create_school", tenantId, {
          name: body.name,
          schoolId: body.schoolId,
          adminEmail: body.adminEmail,
        });
        res.status(201).json(shape(school));
      } catch (err) {
        // Do not leave a sign-in account behind that belongs to no school.
        await auth.deleteUser(fbUser.uid).catch(() => {});
        throw err;
      }
    } catch (err) {
      next(err);
    }
  });

  router.patch("/owner/schools/:tenantId/status", strict, ...owner, async (req, res, next) => {
    try {
      const body = statusBody.parse(req.body);
      const school = await deps.platformStore.getSchool(req.params.tenantId);
      if (!school) throw notFound("School");
      if (school.status === body.status)
        throw new AppError(
          "NO_CHANGE",
          409,
          body.status === "active" ? "The school is already active." : "The school is already switched off.",
        );
      const updated = await deps.platformStore.setStatus(school.tenantId, body);
      await log(
        req,
        body.status === "suspended" ? "suspend_school" : "reactivate_school",
        school.tenantId,
        { reason: body.reason ?? null },
      );
      res.json(shape(updated));
    } catch (err) {
      next(err);
    }
  });

  // Resets the password of one Admin of a school (the school's other users reset through their Admin).
  router.post("/owner/schools/:tenantId/reset-admin", strict, ...owner, async (req, res, next) => {
    try {
      const body = resetBody.parse(req.body);
      const auth = fb();
      const school = await deps.platformStore.getSchool(req.params.tenantId);
      if (!school) throw notFound("School");
      const admin = await deps.userStore.findByEmail(school.tenantId, body.email);
      if (!admin || admin.role !== "admin") throw notFound("Admin account");
      const fbUser = await auth.getUser(admin.firebaseUid);
      const problem = sharedAccountProblem({
        claims: fbUser.customClaims,
        ownerUser: await deps.platformStore.findOwnerByUid(admin.firebaseUid),
        tenantId: school.tenantId,
      });
      if (problem) throw new AppError("SHARED_ACCOUNT", 409, problem);
      await auth.updateUser(admin.firebaseUid, { password: body.password });
      await auth.revokeRefreshTokens(admin.firebaseUid);
      await log(req, "reset_admin", school.tenantId, { email: body.email });
      res.status(204).end();
    } catch (err) {
      next(err);
    }
  });

  return router;
}
