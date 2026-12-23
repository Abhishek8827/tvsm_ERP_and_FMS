import { Router } from "express";
import { z } from "zod";
import { ACCESS_RULES } from "@erp/shared";
import { requirePermission } from "../middleware/requirePermission.js";
import { recordAudit } from "../services/audit.js";
import { AppError } from "../utils/errors.js";

const body = z.object({ enabled: z.boolean() }).strict();

/** Access control: the Admin switches a few extra rights on or off for Cashier and Accountant. */
export function accessRulesRouter(deps, authenticate) {
  const router = Router();
  const admin = [authenticate, requirePermission("access.manage")];

  router.get("/access-rules", ...admin, async (req, res, next) => {
    try {
      const on = await deps.accessStore.enabledKeys(req.user.tenantId);
      res.json({
        rules: ACCESS_RULES.map((r) => ({
          key: r.key,
          label: r.label,
          role: r.role,
          enabled: on.includes(r.key),
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  router.put("/access-rules/:key", ...admin, async (req, res, next) => {
    try {
      const rule = ACCESS_RULES.find((r) => r.key === req.params.key);
      if (!rule)
        throw new AppError(
          "NOT_FOUND",
          404,
          "This access rule does not exist.",
        );
      const { enabled } = body.parse(req.body);
      await deps.accessStore.setEnabled({
        tenantId: req.user.tenantId,
        key: rule.key,
        on: enabled,
        userName: req.user.name,
      });
      await recordAudit(deps, req, {
        action: "update",
        entity: "access_rule",
        entityId: rule.key,
        reason: enabled ? "Access switched on" : "Access switched off",
      });
      res.json({ key: rule.key, enabled });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
