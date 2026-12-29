import { AppError } from "../utils/errors.js";
import { recordAudit } from "../services/audit.js";

/**
 * Authentication for every protected route (TDD 4.1, prompt rule 12):
 *  1. A Firebase ID token must be present and valid (signature, expiry, not revoked).
 *  2. The person must exist in OUR database for this school and be active.
 *  3. The role that counts is the DATABASE role. The custom claim in the token must agree with
 *     it, otherwise the token is stale (e.g. role was changed) and the client is told to refresh.
 * A role or tenant sent by the browser (headers, body, query) is never read.
 *
 * Many schools: the school is the one in the token's signed claim (set only by the server, never
 * by the browser), and the person must exist in THAT school with the same role. The Owner is not
 * in any school: they come from the platform list, have no tenantId, and may only reach
 * /api/owner and /api/auth. A suspended school's people are refused here, before any route runs.
 */
export function createAuthenticate(deps) {
  const { verifyToken, userStore, platformStore, logger } = deps;

  return async function authenticate(req, _res, next) {
    try {
      const header = req.header("authorization") ?? "";
      const match = /^Bearer (.+)$/.exec(header);
      if (!match)
        throw new AppError(
          "UNAUTHENTICATED",
          401,
          "Please sign in to continue.",
        );

      let decoded;
      try {
        decoded = await verifyToken(match[1]);
      } catch (err) {
        logger.warn({ requestId: req.id, code: err?.code }, "Token rejected");
        throw new AppError(
          "INVALID_TOKEN",
          401,
          "Your session is not valid. Please sign in again.",
        );
      }

      if (decoded.role === "owner") {
        const owner = await platformStore?.findOwnerByUid(decoded.uid);
        if (!owner || !owner.isActive)
          throw new AppError(
            "NO_ACCOUNT",
            403,
            "This login is not set up for the school system. Please contact the Admin.",
          );
        const path = (req.originalUrl ?? "").split("?")[0];
        if (!(path.startsWith("/api/owner") || path.startsWith("/api/auth/")))
          throw new AppError(
            "FORBIDDEN",
            403,
            "You do not have permission to do this.",
          );
        req.user = {
          id: owner._id,
          uid: decoded.uid,
          email: owner.email,
          name: owner.name,
          photo: null,
          role: "owner",
          tenantId: null,
        };
        return next();
      }

      // The signed claim names the school; a token without one (older sign-ins) means the default school.
      const tenantId = decoded.tenantId ?? deps.tenantId;
      const user = tenantId
        ? await userStore.findByFirebaseUid(tenantId, decoded.uid)
        : null;
      if (!user) {
        throw new AppError(
          "NO_ACCOUNT",
          403,
          "This login is not set up for the school system. Please contact the Admin.",
        );
      }
      if (!user.isActive) {
        await recordAudit(
          deps,
          { id: req.id, ip: req.ip, user: undefined },
          {
            action: "login_blocked",
            entity: "user",
            entityId: String(user._id),
            reason: "Deactivated account tried to use the system",
          },
        );
        throw new AppError(
          "ACCOUNT_DISABLED",
          403,
          "This account has been deactivated. Please contact the Admin.",
        );
      }
      if ((await platformStore?.schoolStatus(user.tenantId)) === "suspended") {
        throw new AppError(
          "SCHOOL_SUSPENDED",
          403,
          "This school's access is switched off. Please contact Aksoftech support.",
        );
      }
      if (decoded.role !== user.role || tenantId !== user.tenantId) {
        // 401 on purpose: the web client force-refreshes the token once and retries.
        throw new AppError(
          "CLAIMS_STALE",
          401,
          "Your access was updated. Please sign in again.",
        );
      }

      // The school's access switches (a few extra rights, set by the Admin). No store: none are on.
      const access = (await deps.accessStore?.enabledKeys(user.tenantId)) ?? [];
      req.user = {
        id: user._id,
        uid: decoded.uid,
        email: user.email,
        name: user.name,
        photo: user.photo ?? null,
        role: user.role,
        tenantId: user.tenantId,
        employeeId: user.employeeId ? String(user.employeeId) : null,
        access,
      };
      next();
    } catch (err) {
      next(err);
    }
  };
}
