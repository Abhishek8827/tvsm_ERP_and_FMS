import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { requirePermission } from "../middleware/requirePermission.js";
import { recordAudit } from "../services/audit.js";
import { AppError } from "../utils/errors.js";

const pin = z.string().regex(/^\d{4}$/, "The PIN is 4 digits");

/**
 * The 4-digit lock on the System Settings page. Admin only. The PIN is checked here (hashed,
 * with a limit on wrong tries); the page stays locked in the browser until it is accepted.
 */
export function settingsLockRouter(deps, authenticate) {
  const router = Router();
  const admin = [authenticate, requirePermission("settingslock.manage")];
  const limit = rateLimit({
    windowMs: 60_000,
    limit: 20,
    standardHeaders: "draft-7",
    legacyHeaders: false,
  });
  const wrap = (fn) => async (req, res, next) => {
    try {
      await fn(req, res);
    } catch (err) {
      next(err);
    }
  };
  const store = () => deps.settingsLockStore;
  const answer = (r) => {
    if (r.notSet)
      throw new AppError("PIN_NOT_SET", 409, "No PIN has been set yet.");
    if (r.locked)
      throw new AppError(
        "PIN_LOCKED",
        429,
        `Too many wrong tries. Try again in ${r.minutes} minute(s).`,
      );
    if (r.wrong)
      throw new AppError(
        "PIN_WRONG",
        403,
        `Wrong PIN. ${r.triesLeft} ${r.triesLeft === 1 ? "try" : "tries"} left.`,
      );
  };

  router.get(
    "/settings-lock/status",
    ...admin,
    wrap(async (req, res) =>
      res.json({ set: await store().isSet(req.user.tenantId) }),
    ),
  );
  router.post(
    "/settings-lock/setup",
    ...admin,
    limit,
    wrap(async (req, res) => {
      const body = z.object({ pin }).parse(req.body);
      const ok = await store().setup({
        tenantId: req.user.tenantId,
        pin: body.pin,
        userName: req.user.name,
      });
      if (!ok)
        throw new AppError(
          "PIN_EXISTS",
          409,
          "A PIN is already set. Use Change PIN.",
        );
      await recordAudit(deps, req, {
        action: "create",
        entity: "settings_lock",
        reason: "Settings PIN created",
      });
      res.status(201).json({ ok: true });
    }),
  );
  router.post(
    "/settings-lock/verify",
    ...admin,
    limit,
    wrap(async (req, res) => {
      const body = z.object({ pin }).parse(req.body);
      const r = await store().verify({
        tenantId: req.user.tenantId,
        pin: body.pin,
      });
      if (r.locked || r.wrong)
        await recordAudit(deps, req, {
          action: "login_blocked",
          entity: "settings_lock",
          reason: r.locked
            ? "Settings PIN locked after wrong tries"
            : "Wrong Settings PIN",
        });
      answer(r);
      res.json({ ok: true });
    }),
  );
  router.post(
    "/settings-lock/change",
    ...admin,
    limit,
    wrap(async (req, res) => {
      const body = z.object({ currentPin: pin, newPin: pin }).parse(req.body);
      answer(
        await store().verify({
          tenantId: req.user.tenantId,
          pin: body.currentPin,
        }),
      );
      await store().change({
        tenantId: req.user.tenantId,
        newPin: body.newPin,
        userName: req.user.name,
      });
      await recordAudit(deps, req, {
        action: "update",
        entity: "settings_lock",
        reason: "Settings PIN changed",
      });
      res.json({ ok: true });
    }),
  );
  return router;
}
