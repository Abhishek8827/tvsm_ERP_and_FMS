import rateLimit from "express-rate-limit";

/** Owner decision (P6): a signed-in user may make 600 requests a minute; one shared school IP is capped far higher. */
export const USER_LIMIT_PER_MIN = 600;
export const IP_LIMIT_PER_MIN = 3000;

const tooMany = (req, res) =>
  res.status(429).json({
    error: {
      code: "RATE_LIMITED",
      message: "Too many requests. Please wait a minute and try again.",
      requestId: req.id,
    },
  });

/**
 * Limit per signed-in user, not per IP: a whole school sits behind one IP, so an IP limit locks
 * everyone out on a busy fee day. Runs AFTER sign-in, so req.user is the verified user and a
 * stranger cannot pick a bucket by sending a made-up token.
 */
export function perUserLimiter({
  limit = USER_LIMIT_PER_MIN,
  windowMs = 60_000,
} = {}) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    keyGenerator: (req) =>
      `user:${req.user?.tenantId ?? "platform"}:${req.user?.id}`,
    handler: tooMany,
  });
}

/** Sign-in first, then the per-user limit. Used for every router instead of the bare authenticate. */
export function withUserLimit(authenticate, limiter = perUserLimiter()) {
  return (req, res, next) =>
    authenticate(req, res, (err) =>
      err ? next(err) : limiter(req, res, next),
    );
}
