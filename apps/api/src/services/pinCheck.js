import { AppError } from "../utils/errors.js";

/**
 * The Settings PIN as a second lock on one-way actions (session close, promotion).
 * Throws PIN_NOT_SET / PIN_LOCKED / PIN_WRONG; returns when the PIN is right.
 */
export async function assertPin(deps, tenantId, pin) {
  const r = await deps.settingsLockStore.verify({ tenantId, pin });
  if (r.notSet)
    throw new AppError(
      "PIN_NOT_SET",
      409,
      "Set the Settings PIN first (System Settings).",
    );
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
}
