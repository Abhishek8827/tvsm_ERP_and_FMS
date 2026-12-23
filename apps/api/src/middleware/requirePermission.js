import { PERMISSIONS, canWith } from "@erp/shared";
import { AppError } from "../utils/errors.js";

/**
 * Server-side RBAC through the one permission map (docs/ROLES.md section 4). Use AFTER authenticate.
 * The name must exist in the map: a typo fails when the server starts, never silently allows or denies.
 * A role that is not listed, or an unknown role, is refused with 403. Nothing falls back to another role.
 */
export function requirePermission(permission) {
  if (!Object.hasOwn(PERMISSIONS, permission))
    throw new Error(`Unknown permission "${permission}"`);
  return (req, _res, next) => {
    if (!req.user)
      return next(
        new AppError("UNAUTHENTICATED", 401, "Please sign in to continue."),
      );
    if (!canWith(req.user.role, permission, req.user.access))
      return next(
        new AppError(
          "FORBIDDEN",
          403,
          "You do not have permission to do this.",
        ),
      );
    next();
  };
}
