import { Router } from "express";
import rateLimit from "express-rate-limit";
import { requireRole } from "../middleware/requireRole.js";
import { runWipe } from "../services/dataReset.js";
import {
  BACKUP_MAX_AGE_MS,
  HARD_RESET_PHRASE,
  HARD_RESET_PLAN,
  sameKey,
  sameSecret,
  verifyPasswordWithFirebase,
} from "../services/hardReset.js";
import { AppError } from "../utils/errors.js";
import { hardResetBody } from "./hardReset.js";

/**
 * The Owner's hard reset of ONE school (owner decision, P6). Only the platform Owner can run it, and
 * only while the server has it switched on (off by default). Every lock of the school-side route
 * applies: key, security answer, the Owner's own password, the exact phrase, and a backup of that
 * school made in the last 15 minutes (its Admin downloads it). The action is written to the Owner
 * audit before the erase, and to the school's own audit by the erase itself. Never any values.
 */
export function ownerHardResetRouter(deps, authenticate) {
  const router = Router();
  const owner = [authenticate, requireRole("owner")];
  const cfg = () => deps.hardReset ?? { enabled: false };
  const verifyPassword = deps.verifyPassword ?? verifyPasswordWithFirebase;
  const wipe = deps.runWipe ?? runWipe;
  const wrap = (fn) => async (req, res, next) => {
    try {
      await fn(req, res);
    } catch (err) {
      next(err);
    }
  };
  const schoolOf = async (req) => {
    const school = await deps.platformStore.getSchool(req.params.tenantId);
    if (!school) throw new AppError("NOT_FOUND", 404, "School not found.");
    return school;
  };
  const platformLog = (req, action, tenantId, detail) =>
    deps.platformStore.audit({
      actorUid: req.user.uid,
      actorName: req.user.name,
      action,
      targetTenantId: tenantId,
      detail,
    });
  async function lastBackupAt(tenantId) {
    const { rows } = await deps.auditStore.list({
      tenantId,
      filters: { entity: "backup", action: "create" },
      page: 1,
      pageSize: 1,
    });
    return rows[0]?.at ? new Date(rows[0].at) : null;
  }
  const fresh = (at) => !!at && Date.now() - at.getTime() <= BACKUP_MAX_AGE_MS;

  router.get(
    "/owner/schools/:tenantId/hard-reset/status",
    ...owner,
    wrap(async (req, res) => {
      const school = await schoolOf(req);
      const c = cfg();
      if (!c.enabled) return res.json({ enabled: false, name: school.name });
      res.json({
        enabled: true,
        name: school.name,
        question: c.question,
        phrase: HARD_RESET_PHRASE,
        backupFresh: fresh(await lastBackupAt(school.tenantId)),
        backupMinutes: BACKUP_MAX_AGE_MS / 60000,
      });
    }),
  );

  router.post(
    "/owner/schools/:tenantId/hard-reset",
    rateLimit({
      windowMs: 60 * 60_000,
      limit: deps.hardResetLimit ?? 5,
      standardHeaders: "draft-7",
      legacyHeaders: false,
    }),
    ...owner,
    wrap(async (req, res) => {
      const c = cfg();
      if (!c.enabled)
        throw new AppError(
          "HARD_RESET_DISABLED",
          403,
          "Hard reset is switched off on this server.",
        );
      const school = await schoolOf(req);
      const b = hardResetBody.parse(req.body);
      const refuse = async (what) => {
        await platformLog(req, "hard_reset_refused", school.tenantId, {
          why: what,
        });
        throw new AppError(
          "RESET_REFUSED",
          403,
          `Hard reset refused: ${what}.`,
        );
      };
      if (b.phrase !== HARD_RESET_PHRASE)
        throw new AppError(
          "PHRASE_WRONG",
          422,
          `Type ${HARD_RESET_PHRASE} exactly.`,
          { phrase: "Not the exact phrase" },
        );
      if (!sameKey(b.key, c.key)) return refuse("the key is wrong");
      if (!sameSecret(b.answer, c.answer))
        return refuse("the security answer is wrong");
      if (
        !(await verifyPassword({
          email: req.user.email,
          password: b.password,
          apiKey: c.webApiKey,
        }))
      )
        return refuse("the password is wrong");
      if (!fresh(await lastBackupAt(school.tenantId)))
        throw new AppError(
          "BACKUP_REQUIRED",
          409,
          `The school's Admin must download a backup first (within the last ${BACKUP_MAX_AGE_MS / 60000} minutes).`,
        );
      // Written BEFORE the erase, so there is a record even if the erase stops half way.
      await platformLog(req, "hard_reset", school.tenantId, {
        started: true,
        reason: b.reason,
      });
      const out = await wipe(school.tenantId, {
        by: String(req.user.id),
        plan: HARD_RESET_PLAN,
        role: "owner",
        entityId: "hard-reset",
        reason: `Hard reset by the platform Owner: ${b.reason}`,
      });
      res.json({ removed: out.removed, reset: out.reset });
    }),
  );

  return router;
}
