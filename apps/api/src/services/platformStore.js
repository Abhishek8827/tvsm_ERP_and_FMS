import { isValidObjectId } from "mongoose";
import { AuditLog } from "../models/AuditLog.js";
import { PlatformAudit } from "../models/PlatformAudit.js";
import { PlatformUser } from "../models/PlatformUser.js";
import { School } from "../models/School.js";
import { SchoolProfile } from "../models/SchoolProfile.js";
import { Student } from "../models/Student.js";
import { User } from "../models/User.js";

const STATUS_TTL_MS = 30_000;
const SKIP = { _skipTenantCheck: true }; // Owner-level reads look across schools, on purpose

/**
 * Owner-level data: the list of schools, the Owner's own login and the Owner audit. Everything
 * that reaches into a school's own collections here is read-only counting for the Owner's list.
 */
export function makePlatformStore() {
  // authenticate asks "is this school suspended?" on every request: a short cache keeps that cheap.
  // A change made through this store clears it at once; another server instance sees it within TTL.
  const status = new Map(); // tenantId -> { value, at }
  const forget = (tenantId) => status.delete(tenantId);

  return {
    findOwnerByUid: (uid) => PlatformUser.findOne({ firebaseUid: uid }).lean(),
    touchOwnerLogin: (id) =>
      PlatformUser.updateOne(
        { _id: id },
        { $set: { lastLoginAt: new Date() } },
      ),
    createOwner: (doc) => PlatformUser.create(doc),
    listOwners: () => PlatformUser.find({}).sort({ createdAt: 1 }).lean(),
    findOwnerById: (id) =>
      isValidObjectId(id) ? PlatformUser.findById(id).lean() : null,
    updateOwner: (id, patch) =>
      PlatformUser.findByIdAndUpdate(
        id,
        { $set: patch },
        { returnDocument: "after" },
      ).lean(),
    deleteOwner: (id) => PlatformUser.deleteOne({ _id: id }),
    /** Active Owners other than `exceptId`: the platform must never be left with nobody. */
    countActiveOwners: (exceptId = null) =>
      PlatformUser.countDocuments({
        isActive: true,
        ...(exceptId ? { _id: { $ne: exceptId } } : {}),
      }),
    /** The school login (any school) that uses this Firebase account, if any. Read-only, across schools. */
    schoolUserByUid: (uid) =>
      User.collection.findOne(
        { firebaseUid: uid },
        { projection: { email: 1, tenantId: 1 } },
      ),

    /** "active" | "suspended" | null (no record: a school from before the Owner panel). */
    async schoolStatus(tenantId, now = Date.now()) {
      const hit = status.get(tenantId);
      if (hit && now - hit.at < STATUS_TTL_MS) return hit.value;
      const s = await School.findOne({ tenantId }).select("status").lean();
      const value = s?.status ?? null;
      status.set(tenantId, { value, at: now });
      return value;
    },
    getSchool: (tenantId) => School.findOne({ tenantId }).lean(),
    findBySchoolId: (schoolId) => School.findOne({ schoolId }).lean(),
    async activeTenantIds() {
      const rows = await School.find({ status: "active" })
        .select("tenantId")
        .lean();
      return rows.map((r) => r.tenantId);
    },

    /** Makes sure the school this server was started for has a record (idempotent). */
    async ensureSchool({ tenantId, schoolId, name }) {
      return School.findOneAndUpdate(
        { tenantId },
        { $setOnInsert: { tenantId, schoolId, name, status: "active" } },
        { upsert: true, returnDocument: "after" },
      ).lean();
    },

    /** Every school with its student count, user count and last sign-in. */
    async listSchools() {
      const schools = await School.find({}).sort({ createdAt: 1 }).lean();
      const [students, users] = await Promise.all([
        Student.aggregate([
          { $match: { status: "active" } },
          { $group: { _id: "$tenantId", n: { $sum: 1 } } },
        ]).option(SKIP),
        User.aggregate([
          {
            $group: {
              _id: "$tenantId",
              n: { $sum: 1 },
              last: { $max: "$lastLoginAt" },
            },
          },
        ]).option(SKIP),
      ]);
      const sCount = new Map(students.map((r) => [r._id, r.n]));
      const uStat = new Map(users.map((r) => [r._id, r]));
      return schools.map((s) => ({
        ...s,
        studentCount: sCount.get(s.tenantId) ?? 0,
        userCount: uStat.get(s.tenantId)?.n ?? 0,
        lastLoginAt: uStat.get(s.tenantId)?.last ?? null,
      }));
    },

    async createSchool({ tenantId, schoolId, name, createdByName }) {
      const doc = await School.create({
        tenantId,
        schoolId,
        name,
        createdByName,
      });
      forget(tenantId);
      return doc.toObject();
    },
    /** Undo of a school creation that failed halfway. Only called for records this request just created. */
    async discardNewSchool(tenantId, { school, profile }) {
      if (profile) await SchoolProfile.deleteOne({ tenantId });
      if (school) await School.deleteOne({ tenantId });
      forget(tenantId);
    },
    /** The school's printed identity starts with its own name and affiliation number, never TVSM's. */
    createProfile: ({ tenantId, name, affiliationNo, updatedByName }) =>
      SchoolProfile.create({
        tenantId,
        name,
        shortName: name.slice(0, 12),
        affiliationNo,
        updatedByName,
      }),
    async setStatus(tenantId, { status: next, reason }) {
      const set =
        next === "suspended"
          ? { status: next, suspendedReason: reason, suspendedAt: new Date() }
          : { status: next };
      const doc = await School.findOneAndUpdate(
        { tenantId },
        {
          $set: set,
          ...(next === "active"
            ? { $unset: { suspendedReason: 1, suspendedAt: 1 } }
            : {}),
        },
        { returnDocument: "after" },
      ).lean();
      forget(tenantId);
      return doc;
    },
    adminsOf: (tenantId) =>
      User.find({ tenantId, role: "admin" })
        .select("email name isActive")
        .lean(),

    /** Last time each person did something in the school (a sign-in is not "doing"): { userId: Date }. */
    async lastActivityByUser(tenantId) {
      const rows = await AuditLog.aggregate([
        {
          $match: {
            tenantId,
            action: {
              $nin: ["login", "logout", "idle_logout", "login_blocked"],
            },
          },
        },
        { $group: { _id: "$userId", at: { $max: "$at" } } },
      ]);
      return Object.fromEntries(rows.map((r) => [String(r._id), r.at]));
    },

    audit: (entry) => PlatformAudit.create(entry),
    recentAudit: (limit = 50, tenantId = null, actions = null) =>
      PlatformAudit.find({
        ...(tenantId ? { targetTenantId: tenantId } : {}),
        ...(actions ? { action: { $in: actions } } : {}),
      })
        .sort({ at: -1 })
        .limit(limit)
        .lean(),
  };
}
