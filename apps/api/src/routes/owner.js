import { Router } from "express";
import rateLimit from "express-rate-limit";
import {
  ASSIGNABLE_ROLES,
  OWNER_SCHOOL_ID,
  passwordProblem,
} from "@erp/shared";
import { z } from "zod";
import { sharedAccountProblem } from "../services/ownerGuard.js";
import { removeUserSafely } from "../services/userRemoval.js";
import { requireRole } from "../middleware/requireRole.js";
import { AppError, notFound, requireStrongPassword } from "../utils/errors.js";

// Length depends on the role, so it is checked once the role is known.
// A Teacher login needs a staff record, so only the school Admin can make one.
const OWNER_ASSIGNABLE_ROLES = ASSIGNABLE_ROLES.filter((r) => r !== "teacher");
const password = z.string().max(128);
const strongFor = (role) => (b, ctx) => {
  const problem = passwordProblem(
    typeof role === "function" ? role(b) : role,
    b.password,
  );
  if (problem)
    ctx.addIssue({ code: "custom", path: ["password"], message: problem });
};
const createBody = z
  .object({
    name: z.string().trim().min(2, "Enter the school name").max(120),
    schoolId: z
      .string()
      .trim()
      .toUpperCase()
      .regex(
        /^[A-Z0-9]{4,20}$/,
        "School ID: 4 to 20 letters or digits (the affiliation number)",
      )
      .refine(
        (v) => v !== OWNER_SCHOOL_ID,
        "This School ID is reserved for the Owner",
      ),
    adminName: z.string().trim().min(2, "Enter the Admin's name").max(80),
    adminEmail: z.string().trim().toLowerCase().email("Enter a valid email"),
    password,
  })
  .superRefine(strongFor("admin"));
const statusBody = z
  .object({
    status: z.enum(["active", "suspended"]),
    reason: z.string().trim().max(300).optional(),
  })
  .refine((b) => b.status === "active" || (b.reason && b.reason.length >= 3), {
    message: "Say why the school is being switched off",
    path: ["reason"],
  });
const userBody = z
  .object({
    name: z.string().trim().min(2, "Enter the name").max(80),
    email: z.string().trim().toLowerCase().email("Enter a valid email"),
    role: z.enum(OWNER_ASSIGNABLE_ROLES),
    password,
  })
  .superRefine(strongFor((b) => b.role));
const userPatch = z
  .object({
    name: z.string().trim().min(2).max(80).optional(),
    role: z.enum(OWNER_ASSIGNABLE_ROLES).optional(),
    isActive: z.boolean().optional(),
  })
  .strict()
  .refine((b) => Object.keys(b).length > 0, "Nothing to change");
const passwordBody = z.object({ password });
const ownerCreateBody = z
  .object({
    name: z.string().trim().min(2, "Enter the name").max(80),
    email: z.string().trim().toLowerCase().email("Enter a valid email"),
    password,
  })
  .superRefine(strongFor("owner"));
// Name and on/off only. The email is the sign-in identity and is never changed here.
const ownerPatch = z
  .object({
    name: z.string().trim().min(2, "Enter the name").max(80).optional(),
    isActive: z.boolean().optional(),
  })
  .strict()
  .refine((b) => Object.keys(b).length > 0, "Nothing to change");
const ownerPasswordBody = z
  .object({ password })
  .superRefine(strongFor("owner"));
const OWNER_ACTIONS = [
  "create_owner",
  "update_owner",
  "suspend_owner",
  "reactivate_owner",
  "reset_owner_password",
  "delete_owner",
];
const ownerShape = (o, meId) => ({
  id: String(o._id),
  name: o.name,
  email: o.email,
  isActive: o.isActive !== false,
  lastLoginAt: o.lastLoginAt ?? null,
  createdAt: o.createdAt ?? null,
  isYou: String(o._id) === String(meId),
});
const userShape = (u, lastActivity) => ({
  id: String(u._id),
  name: u.name,
  email: u.email,
  role: u.role,
  isActive: u.isActive,
  lastLoginAt: u.lastLoginAt ?? null,
  lastActivityAt: lastActivity ?? null,
});
const resetBody = z
  .object({
    email: z.string().trim().toLowerCase().email(),
    password,
  })
  .superRefine(strongFor("admin"));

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
      throw new AppError(
        "AUTH_NOT_CONFIGURED",
        503,
        "Sign-in service is not configured.",
      );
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

  router.get("/owner/audit", strict, ...owner, async (req, res, next) => {
    try {
      const tenantId =
        typeof req.query.tenantId === "string" ? req.query.tenantId : null;
      const rows = await deps.platformStore.recentAudit(
        50,
        tenantId,
        req.query.kind === "owners" ? OWNER_ACTIONS : null,
      );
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
        throw new AppError(
          "DUPLICATE",
          409,
          "A school with this School ID already exists.",
          {
            schoolId: "Already used",
          },
        );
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
          throw new AppError(
            "DUPLICATE",
            409,
            "This email is already used by another login in the system. Every person needs their own email.",
            {
              adminEmail: "Already used",
            },
          );
        throw err;
      }
      // What this request has created so far, so a failure halfway leaves nothing behind.
      const made = { school: false, profile: false };
      try {
        await auth.setCustomUserClaims(fbUser.uid, { role: "admin", tenantId });
        const school = await store.createSchool({
          tenantId,
          schoolId: body.schoolId,
          name: body.name,
          createdByName: req.user.name,
        });
        made.school = true;
        await store.createProfile({
          tenantId,
          name: body.name,
          affiliationNo: body.schoolId,
          updatedByName: req.user.name,
        });
        made.profile = true;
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
        // Do not leave a sign-in account, a school or a profile behind that belongs to nobody.
        await auth
          .deleteUser(fbUser.uid)
          .catch((e) =>
            deps.logger?.error(
              { err: e },
              "school create: sign-in cleanup failed",
            ),
          );
        await store
          .discardNewSchool(tenantId, made)
          .catch((e) =>
            deps.logger?.error(
              { err: e },
              "school create: record cleanup failed",
            ),
          );
        throw err;
      }
    } catch (err) {
      next(err);
    }
  });

  router.patch(
    "/owner/schools/:tenantId/status",
    strict,
    ...owner,
    async (req, res, next) => {
      try {
        const body = statusBody.parse(req.body);
        const school = await deps.platformStore.getSchool(req.params.tenantId);
        if (!school) throw notFound("School");
        if (school.status === body.status)
          throw new AppError(
            "NO_CHANGE",
            409,
            body.status === "active"
              ? "The school is already active."
              : "The school is already switched off.",
          );
        const updated = await deps.platformStore.setStatus(
          school.tenantId,
          body,
        );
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
    },
  );

  // Resets the password of one Admin of a school (the school's other users reset through their Admin).
  router.post(
    "/owner/schools/:tenantId/reset-admin",
    strict,
    ...owner,
    async (req, res, next) => {
      try {
        const body = resetBody.parse(req.body);
        const auth = fb();
        const school = await deps.platformStore.getSchool(req.params.tenantId);
        if (!school) throw notFound("School");
        const admin = await deps.userStore.findByEmail(
          school.tenantId,
          body.email,
        );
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
    },
  );

  // ---- One school's people. The Owner manages logins and sees WHAT each person did and when,
  // never the amounts or values inside (no fee, salary or student data).
  const schoolOf = async (req) => {
    const school = await deps.platformStore.getSchool(req.params.tenantId);
    if (!school) throw notFound("School");
    return school;
  };
  const userOf = async (tenantId, id) => {
    const u = await deps.userStore.findById(tenantId, id);
    if (!u) throw notFound("User");
    return u;
  };
  const refuseShared = async (auth, user, tenantId) => {
    const fbUser = await auth.getUser(user.firebaseUid);
    const problem = sharedAccountProblem({
      claims: fbUser.customClaims,
      ownerUser: await deps.platformStore.findOwnerByUid(user.firebaseUid),
      tenantId,
    });
    if (problem) throw new AppError("SHARED_ACCOUNT", 409, problem);
  };

  router.get(
    "/owner/schools/:tenantId/users",
    strict,
    ...owner,
    async (req, res, next) => {
      try {
        const school = await schoolOf(req);
        const [{ rows }, last] = await Promise.all([
          deps.userStore.list({
            tenantId: school.tenantId,
            page: 1,
            pageSize: 100,
          }),
          deps.platformStore.lastActivityByUser(school.tenantId),
        ]);
        res.json({
          school: shape(school),
          rows: rows.map((u) => userShape(u, last[String(u._id)])),
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    "/owner/schools/:tenantId/users/:id/activity",
    strict,
    ...owner,
    async (req, res, next) => {
      try {
        const school = await schoolOf(req);
        const user = await userOf(school.tenantId, req.params.id);
        const { rows } = await deps.auditStore.list({
          tenantId: school.tenantId,
          filters: { userId: String(user._id) },
          page: 1,
          pageSize: 40,
        });
        // what and when only: the old and new values stay inside the school
        res.json({
          user: userShape(user),
          rows: rows.map((r) => ({
            at: r.at,
            action: r.action,
            entity: r.entity,
            entityId: r.entityId ?? null,
          })),
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    "/owner/schools/:tenantId/users",
    strict,
    ...owner,
    async (req, res, next) => {
      try {
        const school = await schoolOf(req);
        const body = userBody.parse(req.body);
        const auth = fb();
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
              { email: "Already used" },
            );
          throw err;
        }
        try {
          await auth.setCustomUserClaims(fbUser.uid, {
            role: body.role,
            tenantId: school.tenantId,
          });
          const created = await deps.userStore.create(school.tenantId, {
            firebaseUid: fbUser.uid,
            email: body.email,
            name: body.name,
            role: body.role,
            isActive: true,
          });
          await log(req, "create_user", school.tenantId, {
            email: body.email,
            role: body.role,
          });
          res.status(201).json(userShape(created));
        } catch (err) {
          await auth.deleteUser(fbUser.uid).catch(() => {});
          throw err;
        }
      } catch (err) {
        next(err);
      }
    },
  );

  router.patch(
    "/owner/schools/:tenantId/users/:id",
    strict,
    ...owner,
    async (req, res, next) => {
      try {
        const school = await schoolOf(req);
        const body = userPatch.parse(req.body);
        const before = await userOf(school.tenantId, req.params.id);
        const auth = fb();
        await refuseShared(auth, before, school.tenantId);
        const losesAdmin =
          before.role === "admin" &&
          before.isActive &&
          ((body.role && body.role !== "admin") || body.isActive === false);
        if (
          losesAdmin &&
          (await deps.userStore.countActiveAdmins(school.tenantId)) <= 1
        )
          throw new AppError(
            "LAST_ADMIN",
            409,
            "The school must keep at least one active Admin. Add another Admin first.",
          );
        const updated = await deps.userStore.update(
          school.tenantId,
          before._id,
          body,
        );
        await auth.setCustomUserClaims(before.firebaseUid, {
          role: updated.role,
          tenantId: school.tenantId,
        });
        if (body.isActive !== undefined)
          await auth.updateUser(before.firebaseUid, {
            disabled: !updated.isActive,
          });
        if (body.role || body.isActive === false)
          await auth.revokeRefreshTokens(before.firebaseUid);
        await log(req, "update_user", school.tenantId, {
          user: before.email,
          changed: Object.keys(body),
        });
        res.json(userShape(updated));
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    "/owner/schools/:tenantId/users/:id/reset-password",
    strict,
    ...owner,
    async (req, res, next) => {
      try {
        const school = await schoolOf(req);
        const { password: next1 } = passwordBody.parse(req.body);
        const user = await userOf(school.tenantId, req.params.id);
        requireStrongPassword(user.role, next1);
        const auth = fb();
        await refuseShared(auth, user, school.tenantId);
        await auth.updateUser(user.firebaseUid, { password: next1 });
        await auth.revokeRefreshTokens(user.firebaseUid);
        await log(req, "reset_user_password", school.tenantId, {
          user: user.email,
        });
        res.status(204).end();
      } catch (err) {
        next(err);
      }
    },
  );

  // Same rule as inside the school: only an account that never did anything is erased; otherwise switch it off.
  router.delete(
    "/owner/schools/:tenantId/users/:id",
    strict,
    ...owner,
    async (req, res, next) => {
      try {
        const school = await schoolOf(req);
        const target = await userOf(school.tenantId, req.params.id);
        const auth = fb();
        await refuseShared(auth, target, school.tenantId);
        if (
          target.role === "admin" &&
          target.isActive &&
          (await deps.userStore.countActiveAdmins(school.tenantId)) <= 1
        )
          throw new AppError(
            "LAST_ADMIN",
            409,
            "The school must keep at least one active Admin. Add another Admin first.",
          );
        if (await deps.userStore.hasHistory(school.tenantId, target._id))
          throw new AppError(
            "HAS_HISTORY",
            409,
            `${target.name} has already worked in the system (records carry the name). Switch the account off instead of deleting it.`,
          );
        await removeUserSafely({
          userStore: deps.userStore,
          auth,
          tenantId: school.tenantId,
          target,
        });
        await log(req, "delete_user", school.tenantId, {
          user: target.email,
          role: target.role,
        });
        res.status(204).end();
      } catch (err) {
        next(err);
      }
    },
  );

  // ---- The Owner accounts themselves. Name, on/off, password and delete. The email is never changed:
  // it is the account's identity, and an email can belong to an Owner OR a school login, never both.
  const ownerOf = async (id) => {
    const o = await deps.platformStore.findOwnerById(id);
    if (!o) throw notFound("Owner");
    return o;
  };

  router.get("/owner/owners", strict, ...owner, async (req, res, next) => {
    try {
      const rows = await deps.platformStore.listOwners();
      res.json({ rows: rows.map((o) => ownerShape(o, req.user.id)) });
    } catch (err) {
      next(err);
    }
  });

  router.post("/owner/owners", strict, ...owner, async (req, res, next) => {
    try {
      const body = ownerCreateBody.parse(req.body);
      const auth = fb();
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
            "This email already has a login (an Owner or a school). Every person needs their own email.",
            { email: "Already used" },
          );
        throw err;
      }
      try {
        // No tenantId on purpose: the Owner belongs to the platform, not to a school.
        await auth.setCustomUserClaims(fbUser.uid, { role: "owner" });
        const created = await deps.platformStore.createOwner({
          firebaseUid: fbUser.uid,
          email: body.email,
          name: body.name,
          isActive: true,
        });
        await log(req, "create_owner", null, { email: body.email });
        res.status(201).json(ownerShape(created, req.user.id));
      } catch (err) {
        await auth.deleteUser(fbUser.uid).catch(() => {});
        throw err;
      }
    } catch (err) {
      next(err);
    }
  });

  router.patch(
    "/owner/owners/:id",
    strict,
    ...owner,
    async (req, res, next) => {
      try {
        const body = ownerPatch.parse(req.body);
        const target = await ownerOf(req.params.id);
        const isSelf = String(target._id) === String(req.user.id);
        const switchingOff = body.isActive === false && target.isActive;
        const switchingOn = body.isActive === true && !target.isActive;
        if (switchingOff) {
          if (isSelf)
            throw new AppError(
              "SELF",
              409,
              "You cannot switch off your own account.",
            );
          if ((await deps.platformStore.countActiveOwners(target._id)) < 1)
            throw new AppError(
              "LAST_OWNER",
              409,
              "There must be at least one active Owner.",
            );
        }
        const auth = fb();
        if (switchingOff) {
          // Locked out at once: our record, the Firebase account, and every open session.
          await deps.platformStore.updateOwner(target._id, {
            isActive: false,
          });
          await auth.updateUser(target.firebaseUid, { disabled: true });
          await auth.revokeRefreshTokens(target.firebaseUid);
        } else if (switchingOn) {
          await auth.updateUser(target.firebaseUid, { disabled: false });
          await deps.platformStore.updateOwner(target._id, { isActive: true });
        }
        if (body.name && body.name !== target.name) {
          await auth.updateUser(target.firebaseUid, {
            displayName: body.name,
          });
          await deps.platformStore.updateOwner(target._id, {
            name: body.name,
          });
          await log(req, "update_owner", null, { email: target.email });
        }
        if (switchingOff || switchingOn)
          await log(
            req,
            switchingOff ? "suspend_owner" : "reactivate_owner",
            null,
            { email: target.email },
          );
        res.json(
          ownerShape(
            await deps.platformStore.findOwnerById(target._id),
            req.user.id,
          ),
        );
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    "/owner/owners/:id/reset-password",
    strict,
    ...owner,
    async (req, res, next) => {
      try {
        const body = ownerPasswordBody.parse(req.body);
        const target = await ownerOf(req.params.id);
        const auth = fb();
        await auth.updateUser(target.firebaseUid, { password: body.password });
        await auth.revokeRefreshTokens(target.firebaseUid);
        await log(req, "reset_owner_password", null, { email: target.email });
        res.status(204).end();
      } catch (err) {
        next(err);
      }
    },
  );

  router.delete(
    "/owner/owners/:id",
    strict,
    ...owner,
    async (req, res, next) => {
      try {
        const target = await ownerOf(req.params.id);
        if (String(target._id) === String(req.user.id))
          throw new AppError(
            "SELF",
            409,
            "You cannot delete your own account.",
          );
        if (
          target.isActive &&
          (await deps.platformStore.countActiveOwners(target._id)) < 1
        )
          throw new AppError(
            "LAST_OWNER",
            409,
            "There must be at least one active Owner.",
          );
        // A school person who signs in with this same account would lose their login too.
        const shared = await deps.platformStore.schoolUserByUid(
          target.firebaseUid,
        );
        if (shared)
          throw new AppError(
            "SHARED_ACCOUNT",
            409,
            `A school login (${shared.email}) still uses this sign-in account. It cannot be deleted.`,
          );
        const auth = fb();
        // Same safe order as deleting a school person: switch off first, so a failure leaves it locked, not half-open.
        await deps.platformStore.updateOwner(target._id, { isActive: false });
        try {
          await auth.deleteUser(target.firebaseUid).catch((err) => {
            if (err?.code !== "auth/user-not-found") throw err;
          });
          await deps.platformStore.deleteOwner(target._id);
        } catch {
          throw new AppError(
            "PARTIAL_DELETE",
            500,
            `${target.name} is switched off but was not fully removed. Press Delete again to finish.`,
          );
        }
        await log(req, "delete_owner", null, { email: target.email });
        res.status(204).end();
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
