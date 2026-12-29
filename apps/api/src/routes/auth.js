import { Router } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { OWNER_SCHOOL_ID } from "@erp/shared";
import { recordAudit } from "../services/audit.js";
import { AppError } from "../utils/errors.js";

const sessionEventSchema = z.object({
  event: z.enum(["login", "logout", "idle_logout"]),
});

// A photo arrives already shrunk by the browser (about 15 KB). The cap keeps the database light.
const PHOTO_RE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
const profileSchema = z.object({
  name: z.string().trim().min(2, "Enter your name").max(80).optional(),
  photo: z
    .string()
    .max(70_000, "The photo is too big")
    .regex(PHOTO_RE, "Choose a JPG, PNG or WebP photo")
    .nullable()
    .optional(),
});

/**
 * Failed passwords happen inside Firebase and never reach this server, so Firebase's own
 * sign-in logs cover those (decision X6). Successful logins and logouts are recorded here.
 */
export function authRouter(deps, authenticate) {
  const router = Router();
  const strict = rateLimit({
    windowMs: 60_000,
    limit: 30,
    standardHeaders: "draft-7",
    legacyHeaders: false,
  });

  router.get("/auth/me", strict, authenticate, async (req, res, next) => {
    try {
      // At sign-in the browser sends the School ID the person typed. It must be the School ID of the
      // school this account belongs to (the Owner types the Owner's own ID). It is never used to pick
      // the school: the school comes from the signed account, so this can only refuse, never switch.
      const typed = String(req.get("x-school-id") ?? "")
        .trim()
        .toUpperCase();
      if (typed) {
        const expected =
          req.user.role === "owner"
            ? OWNER_SCHOOL_ID
            : (await deps.platformStore?.getSchool(req.user.tenantId))
                ?.schoolId;
        if (!expected || expected.toUpperCase() !== typed)
          throw new AppError(
            "WRONG_LOGIN",
            403,
            "The School ID, email or password is not correct. Please check and try again.",
          );
      }
    } catch (err) {
      return next(err);
    }
    const { id, email, name, photo, role, tenantId, access } = req.user;
    res.json({
      user: {
        id: String(id),
        email,
        name,
        photo: photo ?? null,
        role,
        tenantId,
        access: access ?? [],
      },
    });
  });

  // Everyone may change their own display name and photo (nothing else: never role or email).
  router.patch(
    "/auth/profile",
    strict,
    authenticate,
    async (req, res, next) => {
      try {
        if (req.user.role === "owner")
          throw new AppError(
            "FORBIDDEN",
            403,
            "You do not have permission to do this.",
          );
        const body = profileSchema.parse(req.body);
        const patch = {};
        if (body.name !== undefined) patch.name = body.name;
        if (body.photo !== undefined) patch.photo = body.photo ?? "";
        if (Object.keys(patch).length === 0)
          throw new AppError("NOTHING_TO_CHANGE", 400, "Nothing to change.");
        const updated = await deps.userStore.update(
          req.user.tenantId,
          req.user.id,
          patch,
        );
        await recordAudit(deps, req, {
          action: "update",
          entity: "user_profile",
          entityId: String(req.user.id),
          oldValue: { name: req.user.name, hadPhoto: !!req.user.photo },
          newValue: { name: updated.name, hasPhoto: !!updated.photo },
        });
        res.json({
          user: {
            id: String(req.user.id),
            email: req.user.email,
            name: updated.name,
            photo: updated.photo || null,
            role: req.user.role,
            tenantId: req.user.tenantId,
          },
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    "/auth/session-event",
    strict,
    authenticate,
    async (req, res, next) => {
      try {
        const { event } = sessionEventSchema.parse(req.body);
        if (req.user.role === "owner") {
          // The Owner is not inside a school: no school audit entry, only the last sign-in time.
          if (event === "login")
            await deps.platformStore?.touchOwnerLogin(req.user.id);
          return res.status(204).end();
        }
        await recordAudit(deps, req, {
          action: event,
          entity: "session",
          entityId: String(req.user.id),
        });
        if (event === "login")
          await deps.userStore.touchLogin(req.user.tenantId, req.user.id);
        res.status(204).end();
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
