import { Router } from "express";
import { z } from "zod";
import { ASSIGNABLE_ROLES, passwordProblem } from "@erp/shared";
import { requirePermission } from "../middleware/requirePermission.js";
import { sharedAccountProblem } from "../services/ownerGuard.js";
import { removeUserSafely } from "../services/userRemoval.js";
import { recordAudit } from "../services/audit.js";
import { AppError, notFound, requireStrongPassword } from "../utils/errors.js";

const listQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
// Length depends on the role, so it is checked with requireStrongPassword once the role is known.
const password = z.string().max(128);
const objectId = /^[a-f\d]{24}$/i;
const createBody = z
  .object({
    name: z.string().trim().min(2, "Enter the name").max(80),
    email: z.string().trim().toLowerCase().email("Enter a valid email"),
    role: z.enum(ASSIGNABLE_ROLES),
    employeeId: z.string().regex(objectId, "Pick a staff member").optional(),
    password,
  })
  .superRefine((b, ctx) => {
    if (b.role === "teacher" && !b.employeeId)
      ctx.addIssue({ code: "custom", path: ["employeeId"], message: "Pick the staff record of this teacher" }); // prettier-ignore
    if (b.role !== "teacher" && b.employeeId)
      ctx.addIssue({ code: "custom", path: ["employeeId"], message: "Only a Teacher login is linked to a staff record" }); // prettier-ignore
    const problem = passwordProblem(b.role, b.password);
    if (problem)
      ctx.addIssue({ code: "custom", path: ["password"], message: problem });
  });
const patchBody = z
  .object({
    name: z.string().trim().min(2).max(80).optional(),
    role: z.enum(ASSIGNABLE_ROLES).optional(),
    employeeId: z.string().regex(objectId, "Pick a staff member").optional(),
    isActive: z.boolean().optional(),
  })
  .strict() // an email (or anything else) is refused, never silently ignored
  .refine((b) => Object.keys(b).length > 0, "Nothing to change");
const resetBody = z.object({ password });

const shape = (u) => ({
  id: String(u._id),
  name: u.name,
  email: u.email,
  role: u.role,
  employeeId: u.employeeId ? String(u.employeeId) : null,
  isActive: u.isActive,
  lastLoginAt: u.lastLoginAt ?? null,
});

/**
 * Admin Users module. Accounts live in Firebase (the password and the sign-in) AND in our
 * database (role and active flag, which is what the server trusts).
 * WHY the rules: a school must never lock itself out, so the Admin cannot demote or
 * deactivate their own account, nor remove the last active Admin. Passwords are never logged,
 * never audited and never returned. Changing role / deactivating also revokes the person's
 * existing sessions so the change applies at once.
 */
export function usersRouter(deps, authenticate) {
  const router = Router();
  /** The staff record a Teacher login points to: active teaching staff, not used by another login. */
  const checkTeacherLink = async (tenantId, employeeId, selfId) => {
    const emp = await deps.employeeStore.findById(tenantId, employeeId);
    if (!emp || emp.status !== "active" || emp.group !== "teaching")
      throw new AppError(
        "VALIDATION_ERROR",
        400,
        "Pick an active teaching staff member.",
        { employeeId: "Not an active teacher" },
      );
    const used = await deps.userStore.findByEmployeeId(tenantId, employeeId);
    if (used && String(used._id) !== String(selfId))
      throw new AppError(
        "DUPLICATE",
        409,
        "This staff member already has a login.",
        { employeeId: "Already linked" },
      );
  };
  const admin = [authenticate, requirePermission("user.manage")];
  const fb = () => {
    if (!deps.firebaseAuth)
      throw new AppError(
        "AUTH_NOT_CONFIGURED",
        503,
        "Sign-in service is not configured.",
      );
    return deps.firebaseAuth;
  };

  // Never change a sign-in account that is also the Owner's (or another school's).
  const refuseSharedAccount = async (auth, target, tenantId) => {
    const fbUser = await auth.getUser(target.firebaseUid);
    const problem = sharedAccountProblem({
      claims: fbUser.customClaims,
      ownerUser: await deps.platformStore?.findOwnerByUid(target.firebaseUid),
      tenantId,
    });
    if (problem) throw new AppError("SHARED_ACCOUNT", 409, problem);
  };

  router.get("/users", ...admin, async (req, res, next) => {
    try {
      const { page, pageSize } = listQuery.parse(req.query);
      const { rows, total } = await deps.userStore.list({
        tenantId: req.user.tenantId,
        page,
        pageSize,
      });
      res.json({ page, pageSize, total, rows: rows.map(shape) });
    } catch (err) {
      next(err);
    }
  });

  router.post("/users", ...admin, async (req, res, next) => {
    try {
      const body = createBody.parse(req.body);
      const tenantId = req.user.tenantId;
      const auth = fb();
      if (body.role === "teacher")
        await checkTeacherLink(tenantId, body.employeeId);
      if (await deps.userStore.findByEmail(tenantId, body.email))
        throw new AppError(
          "DUPLICATE",
          409,
          "An account with this email already exists.",
          {
            email: "Already used",
          },
        );
      let fbUser;
      try {
        fbUser = await auth.createUser({
          email: body.email,
          password: body.password,
          displayName: body.name,
        });
      } catch (err) {
        if (err?.code === "auth/email-already-exists")
          throw new AppError(
            "DUPLICATE",
            409,
            "This email is already used by another login in the system. Every person needs their own email.",
            {
              email: "Already used",
            },
          );
        throw err;
      }
      try {
        await auth.setCustomUserClaims(fbUser.uid, {
          role: body.role,
          tenantId,
        });
        const created = await deps.userStore.create(tenantId, {
          firebaseUid: fbUser.uid,
          email: body.email,
          name: body.name,
          role: body.role,
          ...(body.employeeId ? { employeeId: body.employeeId } : {}),
          isActive: true,
        });
        await recordAudit(deps, req, {
          action: "create",
          entity: "user",
          entityId: String(created._id),
          newValue: { email: body.email, name: body.name, role: body.role },
        });
        res.status(201).json(shape(created));
      } catch (err) {
        // Do not leave a sign-in account behind that has no school account.
        await auth.deleteUser(fbUser.uid).catch(() => {});
        throw err;
      }
    } catch (err) {
      next(err);
    }
  });

  router.patch("/users/:id", ...admin, async (req, res, next) => {
    try {
      const body = patchBody.parse(req.body);
      const tenantId = req.user.tenantId;
      const before = await deps.userStore.findById(tenantId, req.params.id);
      if (!before) throw notFound("User");
      const isSelf = String(before._id) === String(req.user.id);
      const losesAdmin =
        before.role === "admin" &&
        before.isActive &&
        ((body.role && body.role !== "admin") || body.isActive === false);
      if (isSelf && losesAdmin)
        throw new AppError(
          "SELF_LOCKOUT",
          409,
          "You cannot remove your own Admin access. Ask another Admin.",
        );
      if (losesAdmin && (await deps.userStore.countActiveAdmins(tenantId)) <= 1)
        throw new AppError(
          "LAST_ADMIN",
          409,
          "At least one active Admin must remain.",
        );
      // Teacher logins carry a staff link; any other role must not.
      const nextRole = body.role ?? before.role;
      const change = { ...body };
      if (nextRole === "teacher") {
        const link = body.employeeId ?? before.employeeId;
        if (!link)
          throw new AppError(
            "VALIDATION_ERROR",
            400,
            "Pick the staff record of this teacher.",
            { employeeId: "Required for a Teacher" },
          );
        if (body.role === "teacher" || body.employeeId)
          await checkTeacherLink(tenantId, String(link), before._id);
        change.employeeId = String(link);
      } else {
        if (body.employeeId)
          throw new AppError(
            "VALIDATION_ERROR",
            400,
            "Only a Teacher login is linked to a staff record.",
            { employeeId: "Not for this role" },
          );
        change.employeeId = null; // moving away from Teacher removes the link
      }
      const auth = fb();
      await refuseSharedAccount(auth, before, tenantId);
      const updated = await deps.userStore.update(
        tenantId,
        req.params.id,
        change,
      );
      // Keep Firebase in step with our database (claims are only a hint, the DB wins).
      await auth.setCustomUserClaims(before.firebaseUid, {
        role: updated.role,
        tenantId,
      });
      if (body.isActive !== undefined)
        await auth.updateUser(before.firebaseUid, {
          disabled: !updated.isActive,
        });
      if (body.role || body.isActive === false)
        await auth.revokeRefreshTokens(before.firebaseUid);
      await recordAudit(deps, req, {
        action: "update",
        entity: "user",
        entityId: req.params.id,
        oldValue: Object.fromEntries(
          Object.keys(body).map((k) => [k, before[k] ?? null]),
        ),
        newValue: body,
      });
      res.json(shape(updated));
    } catch (err) {
      next(err);
    }
  });

  // Delete: only for an account that never did anything. Otherwise it is switched off, never
  // erased, so receipts and the audit log can always say who did what.
  router.delete("/users/:id", ...admin, async (req, res, next) => {
    try {
      const tenantId = req.user.tenantId;
      const target = await deps.userStore.findById(tenantId, req.params.id);
      if (!target) throw notFound("User");
      if (String(target._id) === String(req.user.id))
        throw new AppError(
          "SELF_DELETE",
          409,
          "You cannot delete your own account.",
        );
      if (
        target.role === "admin" &&
        target.isActive &&
        (await deps.userStore.countActiveAdmins(tenantId)) <= 1
      )
        throw new AppError(
          "LAST_ADMIN",
          409,
          "At least one active Admin must remain.",
        );
      if (await deps.userStore.hasHistory(tenantId, target._id))
        throw new AppError(
          "HAS_HISTORY",
          409,
          `${target.name} has already worked in the system (receipts, vouchers or records carry the name). Switch the account off instead of deleting it.`,
        );
      const auth = fb();
      await refuseSharedAccount(auth, target, tenantId);
      await removeUserSafely({
        userStore: deps.userStore,
        auth,
        tenantId,
        target,
      });
      await recordAudit(deps, req, {
        action: "delete",
        entity: "user",
        entityId: String(target._id),
        oldValue: { email: target.email, name: target.name, role: target.role },
      });
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.post("/users/:id/reset-password", ...admin, async (req, res, next) => {
    try {
      const { password: next1 } = resetBody.parse(req.body);
      const tenantId = req.user.tenantId;
      const target = await deps.userStore.findById(tenantId, req.params.id);
      if (!target) throw notFound("User");
      requireStrongPassword(target.role, next1);
      const auth = fb();
      await refuseSharedAccount(auth, target, tenantId);
      await auth.updateUser(target.firebaseUid, { password: next1 });
      await auth.revokeRefreshTokens(target.firebaseUid); // old sessions must not survive
      // The audit entry records THAT a reset happened, never the password.
      await recordAudit(deps, req, {
        action: "update",
        entity: "user_password",
        entityId: req.params.id,
        reason: "Password reset by Admin",
      });
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
