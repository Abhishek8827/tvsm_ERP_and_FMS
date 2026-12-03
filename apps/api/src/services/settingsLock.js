import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { SettingsLock } from "../models/SettingsLock.js";

export const MAX_TRIES = 5;
export const LOCK_MINUTES = 5;

const hashPin = (pin, salt) => scryptSync(pin, salt, 32).toString("hex");
const same = (a, b) => {
  const x = Buffer.from(a, "hex");
  const y = Buffer.from(b, "hex");
  return x.length === y.length && timingSafeEqual(x, y);
};

/** Data access for the Settings PIN. Returns plain results; the route turns them into answers. */
export function makeSettingsLockStore() {
  return {
    async isSet(tenantId) {
      return !!(await SettingsLock.exists({ tenantId }));
    },
    /** First PIN. Refuses when one exists already (a change needs the current PIN). */
    async setup({ tenantId, pin, userName }) {
      const salt = randomBytes(16).toString("hex");
      try {
        await SettingsLock.create({
          tenantId,
          salt,
          hash: hashPin(pin, salt),
          changedByName: userName,
        });
        return true;
      } catch (err) {
        if (err?.code === 11000) return false;
        throw err;
      }
    },
    /** { ok } | { wrong, triesLeft } | { locked, minutes } | { notSet } */
    async verify({ tenantId, pin, now = new Date() }) {
      const doc = await SettingsLock.findOne({ tenantId }).lean();
      if (!doc) return { notSet: true };
      if (doc.lockedUntil && doc.lockedUntil > now)
        return {
          locked: true,
          minutes: Math.ceil((doc.lockedUntil - now) / 60_000),
        };
      if (same(hashPin(pin, doc.salt), doc.hash)) {
        await SettingsLock.updateOne(
          { tenantId },
          { $set: { failedTries: 0 }, $unset: { lockedUntil: 1 } },
        );
        return { ok: true };
      }
      const failed = (doc.failedTries ?? 0) + 1;
      if (failed >= MAX_TRIES) {
        await SettingsLock.updateOne(
          { tenantId },
          {
            $set: {
              failedTries: 0,
              lockedUntil: new Date(now.getTime() + LOCK_MINUTES * 60_000),
            },
          },
        );
        return { locked: true, minutes: LOCK_MINUTES };
      }
      await SettingsLock.updateOne(
        { tenantId },
        { $set: { failedTries: failed } },
      );
      return { wrong: true, triesLeft: MAX_TRIES - failed };
    },
    async change({ tenantId, newPin, userName }) {
      const salt = randomBytes(16).toString("hex");
      await SettingsLock.updateOne(
        { tenantId },
        {
          $set: {
            salt,
            hash: hashPin(newPin, salt),
            failedTries: 0,
            changedByName: userName,
          },
          $unset: { lockedUntil: 1 },
        },
      );
    },
  };
}
