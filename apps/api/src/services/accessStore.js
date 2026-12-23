import { AccessRules } from "../models/AccessRules.js";

const CACHE_MS = 5000;

/**
 * Access switches per school. The list is cached for a few seconds per school so a request does
 * not hit the database twice; a change clears the cache of this server at once, and other servers
 * pick it up within CACHE_MS.
 */
export function makeAccessStore() {
  const cache = new Map(); // tenantId -> { at, keys }
  return {
    async enabledKeys(tenantId) {
      const hit = cache.get(tenantId);
      if (hit && Date.now() - hit.at < CACHE_MS) return hit.keys;
      const doc = await AccessRules.findOne({ tenantId }).lean();
      const keys = doc?.enabled ?? [];
      cache.set(tenantId, { at: Date.now(), keys });
      return keys;
    },
    /** Switch one rule on or off. Returns the new list. */
    async setEnabled({ tenantId, key, on, userName }) {
      const update = on
        ? { $addToSet: { enabled: key }, $set: { changedByName: userName } }
        : { $pull: { enabled: key }, $set: { changedByName: userName } };
      const doc = await AccessRules.findOneAndUpdate({ tenantId }, update, {
        upsert: true,
        new: true,
        lean: true,
      });
      cache.delete(tenantId);
      return doc.enabled;
    },
  };
}
