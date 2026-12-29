import { STUDENT_CLEARABLE, splitClears } from "../utils/patch.js";
import mongoose from "mongoose";
import { AppError } from "../utils/errors.js";
import {
  CLASS_KEYS,
  addDaysToDateString,
  istStartOfDay,
  receiptNumber,
} from "@erp/shared";
import { AuditLog } from "../models/AuditLog.js";
import { AdvanceCarry } from "../models/AdvanceCarry.js";
import { Charge } from "../models/Charge.js";
import { Counter } from "../models/Counter.js";
import { FeeRevision } from "../models/FeeRevision.js";
import { OldFeeAdjustment } from "../models/OldFeeAdjustment.js";
import { applyFeeRevisions } from "./feeRevisions.js";
import { applyOldFeeAdjustments } from "./oldFees.js";
import { FeeStructure } from "../models/FeeStructure.js";
import { BonafideCertificate } from "../models/BonafideCertificate.js";
import { CertificateRequest } from "../models/CertificateRequest.js";
import { Rebate } from "../models/Rebate.js";
import { TransferCertificate } from "../models/TransferCertificate.js";
import { Receipt } from "../models/Receipt.js";
import { ReceiptCancellation } from "../models/ReceiptCancellation.js";
import { Student } from "../models/Student.js";
import { User } from "../models/User.js";
import { SPLIT_STAGES } from "./receiptSplits.js";

/**
 * Thin data-access layer. Routes and middleware depend on these small objects (not on Mongoose
 * directly) so tests can swap in simple fakes and the database code stays in one place.
 */
// Fields that hold "which user did this" in the school's records.
const REFERENCE_FIELDS = [
  "createdBy",
  "updatedBy",
  "collectedBy",
  "cashierId",
  "issuedBy",
  "requestedBy",
  "decidedBy",
  "authorisedBy",
  "reversedBy",
  "uploadedBy",
  "finalizedBy",
  "startedBy",
  "closedBy",
];

export function makeUserStore() {
  return {
    findByFirebaseUid: (tenantId, firebaseUid) =>
      User.findOne({ tenantId, firebaseUid }).lean(),
    touchLogin: (tenantId, id) =>
      User.updateOne(
        { tenantId, _id: id },
        { $set: { lastLoginAt: new Date() } },
      ),
    findById: (tenantId, id) => User.findOne({ tenantId, _id: id }).lean(),
    findByEmail: (tenantId, email) => User.findOne({ tenantId, email }).lean(),
    async create(tenantId, data) {
      const doc = await User.create({ ...data, tenantId });
      return doc.toObject();
    },
    update(tenantId, id, data) {
      // employeeId: null means "remove the link" (a missing field, never a stored null, so the
      // one-staff-one-login index stays correct).
      const { employeeId, ...rest } = data;
      const change = { $set: rest };
      if (employeeId === null) change.$unset = { employeeId: "" };
      else if (employeeId !== undefined) change.$set.employeeId = employeeId;
      return User.findOneAndUpdate({ tenantId, _id: id }, change, {
        returnDocument: "after",
      }).lean();
    },
    findByEmployeeId: (tenantId, employeeId) =>
      User.findOne({ tenantId, employeeId }).lean(),
    countActiveAdmins: (tenantId) =>
      User.countDocuments({ tenantId, role: "admin", isActive: true }),
    /**
     * Has this person ever DONE something in the system (a receipt, voucher, certificate, setting)?
     * Signing in and out, exports and account management do not count. The audit trail is the
     * record of everything, so it is the one place to look.
     */
    async hasHistory(tenantId, id) {
      // 1) Any record in the school that carries this person's id (who collected, created, approved,
      //    issued...). Receipts, vouchers, certificates, payroll and the rest all keep it, so this still
      //    catches work that was imported or that an old version did not write to the audit trail.
      const who = String(id);
      for (const model of Object.values(mongoose.models)) {
        if (model.modelName === "AuditLog" || model.modelName === "User")
          continue;
        if (model.schema.options.tenantScope === false) continue;
        const fields = REFERENCE_FIELDS.filter((f) => model.schema.path(f));
        if (fields.length === 0) continue;
        const hit = await model.exists({
          tenantId,
          $or: fields.map((f) => ({ [f]: who })),
        });
        if (hit) return true;
      }
      // 2) The audit trail, which records every change a person made.
      const hit = await AuditLog.exists({
        tenantId,
        userId: String(id),
        action: {
          $nin: ["login", "logout", "idle_logout", "login_blocked", "export"],
        },
        entity: { $nin: ["user", "user_password", "session"] },
      });
      return !!hit;
    },
    remove: (tenantId, id) => User.deleteOne({ tenantId, _id: id }),
    async list({ tenantId, page, pageSize }) {
      const filter = { tenantId };
      const [rows, total] = await Promise.all([
        User.find(filter)
          .sort({ role: 1, name: 1 })
          .skip((page - 1) * pageSize)
          .limit(pageSize)
          .lean(),
        User.countDocuments(filter),
      ]);
      return { rows, total };
    },
  };
}

export function makeAuditStore() {
  return {
    async append(entry, { session } = {}) {
      await AuditLog.create([entry], session ? { session } : undefined);
    },
    /** Filtered, newest first. Read-only. Adds the user's name (entries only keep the id). */
    async list({ tenantId, filters = {}, page = 1, pageSize = 50 }) {
      const match = { tenantId };
      if (filters.userId) match.userId = filters.userId;
      if (filters.action) match.action = filters.action;
      // One name, or several separated by commas (the Settings page shows one section's history).
      if (filters.entity) {
        const names = String(filters.entity)
          .split(",")
          .map((n) => n.trim())
          .filter(Boolean);
        match.entity = names.length > 1 ? { $in: names } : names[0];
      }
      if (filters.from || filters.to) {
        match.at = {};
        if (filters.from) match.at.$gte = istStartOfDay(filters.from);
        if (filters.to)
          match.at.$lt = istStartOfDay(addDaysToDateString(filters.to, 1));
      }
      if (filters.q) {
        const rx = { $regex: escapeRegex(filters.q), $options: "i" };
        match.$or = [{ reason: rx }, { entityId: rx }];
      }
      const [rows, total] = await Promise.all([
        AuditLog.find(match)
          .sort({ at: -1, _id: -1 })
          .skip((page - 1) * pageSize)
          .limit(pageSize)
          .lean(),
        AuditLog.countDocuments(match),
      ]);
      const ids = [
        ...new Set(
          rows
            .map((r) => String(r.userId))
            .filter(Boolean)
            .filter((id) => /^[a-f0-9]{24}$/i.test(id)),
        ),
      ];
      const users = ids.length
        ? await User.find({ tenantId, _id: { $in: ids } })
            .select("name")
            .lean()
        : [];
      const nameOf = new Map(users.map((u) => [String(u._id), u.name]));
      return {
        total,
        rows: rows.map((r) => ({
          ...r,
          userName: nameOf.get(String(r.userId)) ?? null,
        })),
      };
    },
    /** What the filter drop-downs offer: people and record types that really appear in the log. */
    async options(tenantId) {
      const [userIds, entities] = await Promise.all([
        AuditLog.distinct("userId", { tenantId }),
        AuditLog.distinct("entity", { tenantId }),
      ]);
      const ids = (userIds ?? [])
        .filter(Boolean)
        .map((id) => String(id))
        .filter((id) => /^[a-f0-9]{24}$/i.test(id));
      const users = await User.find({
        tenantId,
        _id: { $in: ids },
      })
        .select("name role")
        .sort({ name: 1 })
        .lean();
      return {
        users: users.map((u) => ({
          id: String(u._id),
          name: u.name,
          role: u.role,
        })),
        entities: entities.filter(Boolean).sort(),
      };
    },
  };
}

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// "2" before "10": compare scholar numbers as numbers, not as text.
const NUMERIC = { locale: "en", numericOrdering: true };

// Every word typed must match somewhere (AND), and a word can match ANY part of the name,
// father's name, mother's name, admission number, mobile number, address or village (so "sha",
// "rajesh", "9876", "siwal" all work). Tenant + index narrow the scan first.
function addTextSearch(base, q) {
  if (!q || !q.trim()) return;
  const words = q.trim().toLowerCase().split(/\s+/).slice(0, 5);
  base.$and = words.map((w) => {
    const rx = { $regex: escapeRegex(w), $options: "i" };
    return {
      $or: [
        { nameLower: { $regex: escapeRegex(w) } },
        { fatherName: rx },
        { motherName: rx },
        { admissionNo: rx },
        { contactNo: rx },
        { address: rx },
        { village: rx },
      ],
    };
  });
}

/** Mongo condition for "on the bus now" (true) or "not on the bus" (false). */
export function onBusFilter(onBus) {
  const on = {
    usesTransport: true,
    transportFrom: { $exists: true, $ne: null },
  };
  return onBus ? on : { $nor: [on] };
}

/** A Teacher's class as a database filter. A class without sections matches a missing section. */
const scopeFilter = ({ classKey, section }) => ({
  classKey,
  section: section ? section : { $in: [null, ""] },
});

export function makeStudentStore() {
  return {
    /**
     * Changes the session a student's fees start from. Allowed only while nothing has been paid
     * or given: no receipt, no rebate, no fee of an earlier year and no old fee. Moving the start
     * forward removes this year's posted fees. One transaction, with the same per-student lock
     * that receipts take, so a payment cannot slip in between. Returns how many were removed.
     */
    async setFeeStart({ tenantId, id, feeStartSession, fy }) {
      const session = await mongoose.startSession();
      try {
        let removed = 0;
        await session.withTransaction(async () => {
          removed = 0;
          await Counter.updateOne(
            { tenantId, key: `lock:${id}` },
            { $inc: { seq: 1 } },
            { upsert: true, session },
          );
          const used =
            (await Receipt.exists({ tenantId, studentId: id }).session(
              session,
            )) ||
            (await Rebate.exists({ tenantId, studentId: id }).session(
              session,
            )) ||
            (await Charge.exists({
              tenantId,
              studentId: id,
              $or: [
                { fy: { $lt: fy } },
                { head: { $in: ["old_fees", "transport_old"] } },
              ],
            }).session(session));
          if (used)
            throw new AppError(
              "FEE_START_LOCKED",
              409,
              "Fees of this student are already in use (a receipt, a rebate or old fees), so the fee start cannot be changed.",
            );
          await Student.updateOne(
            { tenantId, _id: id },
            feeStartSession
              ? { $set: { feeStartSession } }
              : { $unset: { feeStartSession: 1 } },
            { session },
          );
          if (feeStartSession)
            removed = (
              await Charge.deleteMany(
                { tenantId, studentId: id, fy },
                { session },
              )
            ).deletedCount;
        });
        return removed;
      } finally {
        await session.endSession();
      }
    },
    // Search: exact admission number, or name starting with the text (uses the nameLower index).
    async list({
      tenantId,
      page,
      pageSize,
      q,
      classKey,
      section,
      status,
      leftFy,
      sort,
      dir,
      scope, // a Teacher's { classKey, section }: forces the class, whatever else was asked
    }) {
      const base = { tenantId };
      if (leftFy) base.leftFy = leftFy;
      if (classKey) base.classKey = classKey;
      if (section) base.section = section;
      if (scope) Object.assign(base, scopeFilter(scope));
      addTextSearch(base, q);
      const REASONS = ["left_with_tc", "left_without_tc", "passed_out"];
      const filter = !status
        ? base
        : REASONS.includes(status)
          ? { ...base, status: "inactive", inactiveReason: status }
          : { ...base, status };
      const way = dir === "desc" ? -1 : 1;
      // Every sort ends with the scholar number so the order is stable between pages.
      const SORTS = {
        admissionNo: { admissionNo: way },
        name: { nameLower: way, admissionNo: 1 },
        section: { section: way, admissionNo: 1 },
        address: { address: way, admissionNo: 1 },
        status: { status: way, admissionNo: 1 },
      };
      let rowsPromise;
      if (sort === "class") {
        // Class order is the school order (PG, Nursery, LKG ... 12th), not alphabetical, so we
        // rank each row by its position in CLASS_KEYS before sorting.
        rowsPromise = Student.aggregate([
          { $match: filter },
          {
            $addFields: {
              classRank: { $indexOfArray: [CLASS_KEYS, "$classKey"] },
            },
          },
          { $sort: { classRank: way, section: 1, admissionNo: 1 } },
          { $skip: (page - 1) * pageSize },
          { $limit: pageSize },
        ]).collation(NUMERIC);
      } else {
        rowsPromise = Student.find(filter)
          .sort(SORTS[sort] ?? SORTS.admissionNo)
          .collation(NUMERIC)
          .skip((page - 1) * pageSize)
          .limit(pageSize)
          .lean();
      }
      const [rows, total, active, inactive, sections] = await Promise.all([
        rowsPromise,
        Student.countDocuments(filter),
        // Totals ignore the Status filter, so the cards always show active + inactive = total.
        Student.countDocuments({ ...base, status: "active" }),
        Student.countDocuments({ ...base, status: "inactive" }),
        Student.distinct("section", {
          tenantId,
          ...(scope ? scopeFilter(scope) : classKey ? { classKey } : {}),
        }),
      ]);
      return {
        rows,
        total,
        counts: { active, inactive, total: active + inactive },
        sections: sections.filter(Boolean).sort(),
      };
    },
    // admission number -> student id, for importing old fees against existing students
    async idsByAdmissionNo(tenantId, nos) {
      const rows = await Student.find({ tenantId, admissionNo: { $in: nos } })
        .select("admissionNo")
        .lean();
      return new Map(rows.map((r) => [r.admissionNo, r._id]));
    },
    findById: (tenantId, id, scope) =>
      Student.findOne({
        tenantId,
        _id: id,
        ...(scope ? scopeFilter(scope) : {}),
      }).lean(),
    findManyByIds: (tenantId, ids) =>
      Student.find({ tenantId, _id: { $in: ids } })
        .select("admissionNo name classKey")
        .lean(),
    /**
     * Which of these students already have money or certificate records. Those records are
     * immutable, so such a student can never be deleted (only made inactive).
     * Returns a Map: studentId -> list of plain-English record names.
     */
    async recordsBlockingDelete(tenantId, ids) {
      const where = { tenantId, studentId: { $in: ids } };
      const kinds = [
        ["receipt", Receipt],
        ["rebate", Rebate],
        ["Transfer Certificate", TransferCertificate],
        ["Bonafide certificate", BonafideCertificate],
        ["certificate request", CertificateRequest],
      ];
      const found = await Promise.all(
        kinds.map(([, model]) => model.distinct("studentId", where)),
      );
      const out = new Map();
      kinds.forEach(([name], i) => {
        for (const id of found[i]) {
          const key = String(id);
          out.set(key, [...(out.get(key) ?? []), name]);
        }
      });
      return out;
    },
    // Permanent delete (Admin decision): the row is removed and its scholar number is free again.
    // The audit log keeps who deleted it, when, why, and the student's number and name.
    async deleteMany(tenantId, ids) {
      const res = await Student.deleteMany({ tenantId, _id: { $in: ids } });
      return res.deletedCount;
    },
    async existingAdmissionNos(tenantId, list) {
      const found = await Student.find({ tenantId, admissionNo: { $in: list } })
        .select("admissionNo")
        .lean();
      return new Set(found.map((s) => s.admissionNo));
    },
    // Students for the Fees Database (filters narrow the set before fees are worked out).
    async forFees(tenantId, f = {}) {
      const base = { tenantId };
      for (const k of [
        "classKey",
        "section",
        "village",
        "category",
        "gender",
        "status",
      ])
        if (f[k]) base[k] = f[k];
      if (f.newAdmission !== undefined) base.isNewAdmission = f.newAdmission;
      if (f.rte !== undefined) base.isRTE = f.rte;
      addTextSearch(base, f.q);
      // "Uses transport" = on the bus NOW, the same meaning as the Transport module: entered there
      // (has a start month) and not stopped. The old Excel flag alone does not count.
      if (f.transport !== undefined)
        base.$and = [...(base.$and ?? []), onBusFilter(f.transport)];
      return Student.find(base)
        .select(
          "admissionNo name fatherName classKey section contactNo address village usesTransport isNewAdmission isRTE status category gender",
        )
        .collation(NUMERIC)
        .sort({ admissionNo: 1 })
        .lean();
    },
    // Active students for fee-plan posting: optional class and/or explicit ids.
    activeForPlan: (tenantId, { classKey, ids } = {}) =>
      Student.find({
        tenantId,
        status: "active",
        ...(classKey ? { classKey } : {}),
        ...(ids ? { _id: { $in: ids } } : {}),
      }).lean(),
    findByAdmissionNos: (tenantId, list) =>
      Student.find({ tenantId, admissionNo: { $in: list } }).lean(),
    /**
     * The Transport module list. state: 'on' (on the bus now), 'stopped' (was on the bus),
     * 'pending' (flagged as bus student in the old Excel but not entered in the module yet),
     * or none = all three. Numbers sort as numbers.
     */
    async listTransport(
      tenantId,
      { q, state, page = 1, pageSize = 25, all = false } = {},
    ) {
      const f = { tenantId, status: "active" };
      const states = {
        on: {
          usesTransport: true,
          transportFrom: { $exists: true, $ne: null },
        },
        stopped: {
          usesTransport: false,
          transportFrom: { $exists: true, $ne: null },
        },
        pending: {
          usesTransport: true,
          $or: [{ transportFrom: { $exists: false } }, { transportFrom: null }],
        },
      };
      // addTextSearch fills f.$and, so the text filter goes first and "any transport" joins it.
      addTextSearch(f, q);
      if (state) Object.assign(f, states[state]);
      else
        f.$and = [
          ...(f.$and ?? []),
          {
            $or: [
              { usesTransport: true },
              { transportFrom: { $exists: true, $ne: null } },
            ],
          },
        ];
      const cursor = Student.find(f)
        .select(
          "admissionNo name fatherName classKey section contactNo address village usesTransport transportFrom transportUntil",
        )
        .collation(NUMERIC)
        .sort({ admissionNo: 1 });
      if (!all) cursor.skip((page - 1) * pageSize).limit(pageSize);
      const [rows, total] = await Promise.all([
        cursor.lean(),
        Student.countDocuments(f),
      ]);
      return { rows, total };
    },
    async createMany(tenantId, docs) {
      const made = await Student.insertMany(
        docs.map((d) => ({ ...d, tenantId, nameLower: d.name.toLowerCase() })),
        { ordered: false },
      );
      return made.length;
    },
    // Import re-upload: set each field ONLY if it is still empty in the database right now,
    // so a value saved meanwhile (or earlier) is never overwritten.
    async fillMissing(tenantId, id, patch) {
      const set = {};
      for (const [k, v] of Object.entries(patch)) {
        set[k] = {
          $cond: [
            { $in: [{ $ifNull: [`$${k}`, ""] }, ["", null]] },
            { $literal: v },
            `$${k}`,
          ],
        };
      }
      set.updatedAt = new Date();
      const res = await Student.updateOne({ tenantId, _id: id }, [
        { $set: set },
      ]);
      return res.modifiedCount;
    },
    async create(tenantId, data) {
      const doc = await Student.create({
        ...data,
        tenantId,
        nameLower: data.name.toLowerCase(),
      });
      return doc.toObject();
    },
    update: (tenantId, id, data) =>
      Student.findOneAndUpdate(
        { tenantId, _id: id },
        (() => {
          const { set, unset } = splitClears(data, STUDENT_CLEARABLE);
          if (data.name) set.nameLower = data.name.toLowerCase();
          return {
            ...(Object.keys(set).length ? { $set: set } : {}),
            ...(Object.keys(unset).length ? { $unset: unset } : {}),
          };
        })(),
        { returnDocument: "after", runValidators: true },
      ).lean(),
  };
}

export function makeFeeStore() {
  return {
    // The FINAL chart only: every billing path uses this, so a draft can never charge anyone.
    get: (tenantId, fy) =>
      FeeStructure.findOne({ tenantId, fy, draft: { $ne: true } }).lean(),
    // Draft or final: only the Fee Structure screen's own routes use this.
    getAny: (tenantId, fy) => FeeStructure.findOne({ tenantId, fy }).lean(),
    // Only the due day changes; everything else in the chart is left alone.
    setDueDay: (tenantId, fy, dueDay) =>
      FeeStructure.findOneAndUpdate(
        { tenantId, fy },
        { $set: { dueDay } },
        { returnDocument: "after" },
      ).lean(),
    save: (tenantId, fy, data) =>
      FeeStructure.findOneAndUpdate(
        { tenantId, fy },
        { $set: { ...data, fy } },
        {
          returnDocument: "after",
          upsert: true,
          runValidators: true,
          setDefaultsOnInsert: true,
        },
      ).lean(),
  };
}

const adjustmentsFor = (tenantId, fy, studentIds) =>
  OldFeeAdjustment.find({ tenantId, fy, studentId: { $in: studentIds } })
    .select("studentId head deltaPaise")
    .lean();

const revisionsFor = (tenantId, fy, studentIds) =>
  FeeRevision.find({ tenantId, fy, studentId: { $in: studentIds } })
    .select("chargeId deltaPaise")
    .lean();

// Old-fee corrections first, then mid-year fee changes (they touch different heads, so order is safe).
const withAdjustments = async (tenantId, fy, rows, studentIds) =>
  applyFeeRevisions(
    applyOldFeeAdjustments(
      rows,
      await adjustmentsFor(tenantId, fy, studentIds),
    ),
    await revisionsFor(tenantId, fy, studentIds),
  );

/**
 * Advance carried from a closed year (see models/AdvanceCarry.js). Insert-only. The fee engine
 * wants `[{ head, amount }]`; every dues screen reads it through here.
 */
export function makeAdvanceStore() {
  const shape = (rows) =>
    rows.map((r) => ({ head: r.head, amount: r.amountPaise }));
  return {
    /** Advance usable in `fy` for one student. */
    async listForStudent(tenantId, studentId, fy) {
      return shape(await AdvanceCarry.find({ tenantId, studentId, fy }).lean());
    },
    /** Same for many students: Map(studentId -> [{ head, amount }]). */
    async listForStudents(tenantId, studentIds, fy) {
      const out = new Map();
      if (!studentIds.length) return out;
      const rows = await AdvanceCarry.find({
        tenantId,
        fy,
        studentId: { $in: studentIds },
      }).lean();
      for (const r of rows) {
        const key = String(r.studentId);
        out.set(key, [...(out.get(key) ?? []), ...shape([r])]);
      }
      return out;
    },
    /**
     * Writes the carry of one close. Add-only: a retry writes only what is missing, so the same
     * advance is never carried twice. Returns how many carries of this source year now exist.
     */
    async postCarry(tenantId, toFy, items, { fromFy, closeId }) {
      if (items.length) {
        const have = await AdvanceCarry.find({
          tenantId,
          fy: toFy,
          fromFy,
          studentId: { $in: [...new Set(items.map((i) => i.studentId))] },
        })
          .select("studentId head")
          .lean();
        const done = new Set(have.map((r) => `${r.studentId}|${r.head}`));
        const missing = items.filter(
          (i) => !done.has(`${i.studentId}|${i.head}`),
        );
        if (missing.length)
          await AdvanceCarry.insertMany(
            missing.map((i) => ({
              tenantId,
              studentId: i.studentId,
              fy: toFy,
              fromFy,
              closeId,
              head: i.head,
              amountPaise: i.amountPaise,
            })),
            { ordered: false },
          );
      }
      return AdvanceCarry.countDocuments({ tenantId, fy: toFy, fromFy });
    },
  };
}

export function makeChargeStore() {
  return {
    /**
     * Moves the due date of monthly charges that are NOT yet due (their stored date is after
     * `today`) to `dueDay` of their own month. Past months, once-only and opening charges are
     * never touched. Returns how many charges were moved.
     */
    async moveMonthlyDueDay(tenantId, fy, dueDay, today) {
      const rows = await Charge.find({
        tenantId,
        fy,
        period: /^\d{4}-\d{2}$/,
        dueDate: { $gt: today },
      })
        .select("period dueDate")
        .lean();
      const dd = String(dueDay).padStart(2, "0");
      const ops = rows
        .filter((c) => c.dueDate !== `${c.period}-${dd}`)
        .map((c) => ({
          updateOne: {
            filter: { tenantId, _id: c._id },
            update: { $set: { dueDate: `${c.period}-${dd}` } },
          },
        }));
      if (ops.length === 0) return 0;
      await Charge.bulkWrite(ops, { ordered: false });
      return ops.length;
    },
    // The years this student has any fee in (B9: finds older years that are not closed yet).
    yearsForStudent: (tenantId, studentId) =>
      Charge.distinct("fy", { tenantId, studentId }),
    // The years the school has any fee in.
    years: (tenantId) => Charge.distinct("fy", { tenantId }),
    // Used only when students are permanently deleted: their unpaid fee plan goes with them.
    deleteForStudents: (tenantId, studentIds) =>
      Charge.deleteMany({ tenantId, studentId: { $in: studentIds } }),
    // Old (opening) fees already imported: Set of "studentId|head"
    async openingKeys(tenantId, fy, studentIds) {
      const rows = await Charge.find({
        tenantId,
        fy,
        studentId: { $in: studentIds },
        head: { $in: ["old_fees", "transport_old"] },
      })
        .select("studentId head")
        .lean();
      return new Set(rows.map((r) => `${r.studentId}|${r.head}`));
    },
    // Used when a student leaves the bus: unpaid, unreferenced transport months are removed.
    deleteByIds: (tenantId, ids) =>
      Charge.deleteMany({ tenantId, _id: { $in: ids } }),
    // Adds many single charges at once; existing ones (same student/head/period) are left alone.
    async postBatch(tenantId, fy, items) {
      if (items.length === 0) return 0;
      const result = await Charge.bulkWrite(
        items.map((c) => ({
          updateOne: {
            filter: {
              tenantId,
              studentId: c.studentId,
              fy,
              head: c.head,
              period: c.period,
            },
            update: {
              // WHY only these: the filter's equality fields are copied into the new document by
              // Mongo itself; repeating them here is a path conflict.
              $setOnInsert: { dueDate: c.dueDate, amountPaise: c.amountPaise },
            },
            upsert: true,
          },
        })),
        { ordered: false },
      );
      return result.upsertedCount;
    },
    /**
     * Writes the Old Fees a session close carries into `toFy`, each marked with where it came
     * from. Add-only: a retry after a stop writes only what is missing. Returns how many carried
     * charges of this source year now exist, so the caller can prove none was skipped.
     */
    async postCarry(tenantId, toFy, items, { fromFy, closeId }) {
      if (items.length) {
        await Charge.bulkWrite(
          items.map((c) => ({
            updateOne: {
              filter: {
                tenantId,
                studentId: c.studentId,
                fy: toFy,
                head: c.head,
                period: c.period,
              },
              update: {
                $setOnInsert: {
                  dueDate: c.dueDate,
                  amountPaise: c.amountPaise,
                  carry: { fromFy, closeId },
                },
              },
              upsert: true,
            },
          })),
          { ordered: false },
        );
      }
      return Charge.countDocuments({
        tenantId,
        fy: toFy,
        "carry.fromFy": fromFy,
      });
    },
    /**
     * Opening Old Fees that already exist in `toFy` for a student/head the close wants to carry,
     * but were NOT written by a close (for example imported by hand). The close would skip them
     * silently, so it must stop and say so instead.
     */
    async carryConflicts(tenantId, toFy, items) {
      if (!items.length) return 0;
      const want = new Set(items.map((i) => `${i.studentId}|${i.head}`));
      const rows = await Charge.find({
        tenantId,
        fy: toFy,
        period: "opening",
        head: { $in: ["old_fees", "transport_old"] },
        studentId: { $in: [...new Set(items.map((i) => i.studentId))] },
      })
        .select("studentId head carry")
        .lean();
      return rows.filter(
        (r) => !r.carry?.fromFy && want.has(`${r.studentId}|${r.head}`),
      ).length;
    },
    // True when any monthly instalment of this year is already posted (so the billing months are locked).
    async hasMonthlyCharges(tenantId, fy) {
      return Boolean(
        await Charge.exists({ tenantId, fy, period: /^\d{4}-\d{2}$/ }),
      );
    },
    // True when this head already has a charge in the year (so it cannot move to the other receipt).
    async headHasCharges(tenantId, fy, head) {
      return Boolean(await Charge.exists({ tenantId, fy, head }));
    },
    // Every posted fee of the year that the chart prices (not carried-forward old fees), with
    // earlier fee changes applied. Used when a locked fee is changed.
    async feeChargesForYear(tenantId, fy) {
      const rows = await Charge.find({
        tenantId,
        fy,
        head: { $nin: ["old_fees", "transport_old"] },
      }).lean();
      const ids = [...new Set(rows.map((r) => r.studentId))];
      return applyFeeRevisions(rows, await revisionsFor(tenantId, fy, ids));
    },
    // Saves one batch of fee changes. If another Apply got there first (same charge, same number in
    // the series), nothing is saved and the caller is told to preview again.
    async saveRevisions(tenantId, docs) {
      if (!docs.length) return 0;
      // All or nothing: a lost race on one charge must not leave the other students half-revised.
      const session = await mongoose.startSession();
      try {
        let saved = 0;
        await session.withTransaction(async () => {
          const out = await FeeRevision.insertMany(
            docs.map((d) => ({ ...d, tenantId })),
            { session, ordered: true },
          );
          saved = out.length;
        });
        return saved;
      } catch (err) {
        if (
          err?.code === 11000 ||
          err?.writeErrors?.some?.((w) => w.code === 11000)
        )
          throw new AppError(
            "REVISION_CHANGED",
            409,
            "The fees were changed by someone else just now. Preview again before applying.",
          );
        throw err;
      } finally {
        await session.endSession();
      }
    },
    // Old-fee charges come back with the Admin's corrections applied (the imported charge itself
    // is never edited), so every screen and every receipt sees the corrected amount.
    async listForStudents(tenantId, studentIds, fy) {
      const rows = await Charge.find({
        tenantId,
        fy,
        studentId: { $in: studentIds },
      })
        .select("studentId head period dueDate amountPaise")
        .lean();
      return withAdjustments(tenantId, fy, rows, studentIds);
    },
    async listForStudent(tenantId, studentId, fy) {
      const rows = await Charge.find({ tenantId, studentId, fy })
        .sort({ dueDate: 1 })
        .lean();
      return withAdjustments(tenantId, fy, rows, [studentId]);
    },
    // Adds only the charges that do not exist yet; returns how many were new.
    async postMany(tenantId, studentId, fy, charges) {
      const result = await Charge.bulkWrite(
        charges.map((c) => ({
          updateOne: {
            filter: { tenantId, studentId, fy, head: c.head, period: c.period },
            update: {
              $setOnInsert: (({ head: _h, period: _p, amount, ...rest }) => ({
                ...rest,
                amountPaise: amount,
              }))(c),
            },
            upsert: true,
          },
        })),
        { ordered: false },
      );
      return result.upsertedCount;
    },
  };
}

// (The rebate store itself lives in rebateStore.js.)
// Active rebates as ONE pseudo receipt that carries only concession lines. WHY: the fee engine
// reads `receipts`; a rebate lowers what a charge asks for but is not a payment, so it has no
// receipt `lines` (no money) - only `concessionLines`.
async function rebateCredits(tenantId, studentId, fy, session = null) {
  const rows = await Rebate.find({ tenantId, studentId, fy, status: "active" })
    .session(session)
    .lean();
  const concessionLines = rows.flatMap((r) => r.lines);
  return concessionLines.length ? [{ lines: [], concessionLines }] : [];
}

// Receipts that were cancelled no longer count as payments (their money is not "paid").
async function cancelledReceiptIds(tenantId, extra = {}, session = null) {
  const rows = await ReceiptCancellation.find({
    tenantId,
    status: "cancelled",
    ...extra,
  })
    .select("receiptId")
    .session(session)
    .lean();
  return rows.map((r) => r.receiptId);
}

/** The latest REJECTED cancellation request per receipt (what the Cashier must be able to see). */
async function latestRejections(tenantId, receiptIds) {
  if (receiptIds.length === 0) return new Map();
  const rows = await ReceiptCancellation.find({
    tenantId,
    receiptId: { $in: receiptIds },
    status: "rejected",
  })
    .sort({ decidedAt: 1 })
    .lean();
  // Sorted oldest first, so the last one written into the map is the newest.
  return new Map(rows.map((r) => [String(r.receiptId), r]));
}

const isDuplicateKey = (err) => err?.code === 11000;
const isRetryable = (err) =>
  isDuplicateKey(err) || err?.hasErrorLabel?.("TransientTransactionError");

/**
 * Receipts. `issue` is the ONE place a receipt is created, and it does everything in a single
 * database transaction (rules 4, 5, 9):
 *   1. same Idempotency-Key again  -> returns the receipt already made (no second receipt, no
 *      second number), so a double click or a network retry is harmless;
 *   2. locks the student (two cashiers paying for one student queue up);
 *   3. re-reads the student's earlier receipts and re-checks the rules (`build`), so the amount
 *      is validated against the TRUE current state, not what the screen showed;
 *   4. takes the next gap-free number and saves the receipt (and its audit entry) together.
 * If any step fails, nothing is saved and the number is not used up.
 */
export function makeReceiptStore() {
  return {
    /**
     * The number the NEXT receipt of this kind will get. Read-only: it never uses up a number
     * (the real one is taken by the counter inside the receipt's own transaction), so if another
     * counter issues a receipt first this preview is one behind.
     */
    async nextNumber(tenantId, kind, fy) {
      const c = await Counter.findOne({
        tenantId,
        key: `receipt:${kind}:${fy}`,
      })
        .select("seq")
        .lean();
      return receiptNumber(kind, fy, (c?.seq ?? 0) + 1);
    },
    // `allYears`: look at the person's receipts of EVERY year, not only `fy` (an admission form can
    // be paid across the 1 April change; the number still comes from `fy`).
    async issue({
      tenantId,
      studentId,
      fy,
      kind,
      idempotencyKey,
      build,
      audit,
      allYears = false,
    }) {
      const find = (session) =>
        Receipt.findOne({ tenantId, idempotencyKey })
          .session(session ?? null)
          .lean();
      let lastError;
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const session = await mongoose.startSession();
        try {
          let result;
          await session.withTransaction(async () => {
            const existing = await find(session);
            if (existing) {
              result = { receipt: existing, replay: true };
              return;
            }
            await Counter.updateOne(
              { tenantId, key: `lock:${studentId}` },
              { $inc: { seq: 1 } },
              { upsert: true, session },
            );
            // WHY cancelled ones are left out: a cancelled receipt's money was never kept, so it
            // must not count as paid when the next receipt is checked.
            const gone = await cancelledReceiptIds(
              tenantId,
              { studentId },
              session,
            );
            const prior = [
              ...(await Receipt.find({
                tenantId,
                studentId,
                ...(allYears ? {} : { fy }),
                _id: { $nin: gone },
              })
                .session(session)
                .lean()),
              ...(allYears
                ? []
                : await rebateCredits(tenantId, studentId, fy, session)),
            ];
            const doc = await build(prior);
            const counter = await Counter.findOneAndUpdate(
              { tenantId, key: `receipt:${kind}:${fy}` },
              { $inc: { seq: 1 } },
              { upsert: true, returnDocument: "after", session },
            ).lean();
            const [created] = await Receipt.create(
              [
                {
                  ...doc,
                  tenantId,
                  kind,
                  fy,
                  studentId,
                  idempotencyKey,
                  seq: counter.seq,
                  number: receiptNumber(kind, fy, counter.seq),
                },
              ],
              { session },
            );
            const saved = created.toObject();
            if (audit) await audit(saved, session);
            result = { receipt: saved, replay: false };
          });
          return result;
        } catch (err) {
          lastError = err;
          if (isDuplicateKey(err)) {
            // Lost a race with the same Idempotency-Key: the winner's receipt is the answer.
            const existing = await find(null);
            if (existing) return { receipt: existing, replay: true };
          }
          if (!isRetryable(err)) throw err;
        } finally {
          await session.endSession();
        }
      }
      throw lastError;
    },
    /**
     * Saves ONE receipt that was written before this system (Admin import). Same safety as issue():
     * one transaction, the student's lock, the student's live receipts re-read inside it, and the
     * idempotency key, so the same file imported twice never doubles a receipt. It does NOT take a
     * number from the live counter (the receipt keeps its old number) and it ignores Day Close:
     * the money is old, so it never changes a closed day.
     * Returns { receipt, replay }.
     */
    async issueImported({
      tenantId,
      studentId,
      fy,
      kind,
      idempotencyKey,
      importedNo,
      number,
      build,
    }) {
      const find = (session) =>
        Receipt.findOne({ tenantId, idempotencyKey })
          .session(session ?? null)
          .lean();
      let lastError;
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const session = await mongoose.startSession();
        try {
          let result;
          await session.withTransaction(async () => {
            const existing = await find(session);
            if (existing) {
              result = { receipt: existing, replay: true };
              return;
            }
            await Counter.updateOne(
              { tenantId, key: `lock:${studentId}` },
              { $inc: { seq: 1 } },
              { upsert: true, session },
            );
            const gone = await cancelledReceiptIds(
              tenantId,
              { studentId },
              session,
            );
            const prior = [
              ...(await Receipt.find({
                tenantId,
                studentId,
                fy,
                _id: { $nin: gone },
              })
                .session(session)
                .lean()),
              ...(await rebateCredits(tenantId, studentId, fy, session)),
            ];
            const doc = await build(prior);
            const [created] = await Receipt.create(
              [
                {
                  ...doc,
                  tenantId,
                  kind,
                  fy,
                  studentId,
                  idempotencyKey,
                  imported: true,
                  importedNo,
                  seq: 1_000_000 + importedNo,
                  number,
                },
              ],
              { session },
            );
            result = { receipt: created.toObject(), replay: false };
          });
          return result;
        } catch (err) {
          lastError = err;
          if (isDuplicateKey(err)) {
            const existing = await find(null);
            if (existing) return { receipt: existing, replay: true };
          }
          if (!isRetryable(err)) throw err;
        } finally {
          await session.endSession();
        }
      }
      throw lastError;
    },
    /** Which of these idempotency keys already have a receipt (an earlier import). */
    async importedKeys(tenantId, keys) {
      const rows = await Receipt.find({
        tenantId,
        idempotencyKey: { $in: keys },
      })
        .select("idempotencyKey")
        .lean();
      return new Set(rows.map((r) => r.idempotencyKey));
    },
    /** Students (of these) who already have a receipt made in this system for the year. */
    async studentsWithLiveReceipts(tenantId, fy, studentIds) {
      const rows = await Receipt.distinct("studentId", {
        tenantId,
        fy,
        studentId: { $in: studentIds },
        imported: { $ne: true },
      });
      return new Set(rows.map(String));
    },
    // A receipt of this student by its full number ("2026-27/S-2054", or an older "S-FY2026-27/2054") or just the digits
    // ("2054"). Cancelled receipts are not returned (they carry no money).
    async findForStudentByNumber(tenantId, studentId, text) {
      const t = String(text).trim();
      const or = [{ number: t }];
      if (/^\d{1,9}$/.test(t)) or.push({ seq: Number(t) });
      const rows = await Receipt.find({ tenantId, studentId, $or: or }).lean();
      const gone = new Set(
        (await cancelledReceiptIds(tenantId, { studentId })).map(String),
      );
      return rows.find((r) => !gone.has(String(r._id))) ?? null;
    },
    async findById(tenantId, id) {
      const receipt = await Receipt.findOne({ tenantId, _id: id }).lean();
      if (!receipt) return null;
      const c = await ReceiptCancellation.findOne({
        tenantId,
        receiptId: id,
        status: { $in: ["requested", "cancelled"] },
      }).lean();
      const rejection = c
        ? null
        : ((await latestRejections(tenantId, [receipt._id])).get(String(id)) ??
          null);
      return { ...receipt, cancellation: c ?? null, rejection };
    },
    // Only receipts that still count (cancelled ones are left out), used for dues and ledgers.
    async listForStudent(tenantId, studentId, fy) {
      const gone = await cancelledReceiptIds(tenantId, { studentId });
      const rows = await Receipt.find({
        tenantId,
        studentId,
        fy,
        _id: { $nin: gone },
      })
        .sort({ issuedAt: 1 })
        .lean();
      return [...rows, ...(await rebateCredits(tenantId, studentId, fy))];
    },
    // Student fee details: EVERY receipt of one student (cancelled ones too, with who cancelled
    // and why), newest first. Cancelled receipts are marked so they are never counted as money in.
    async listByStudent(tenantId, studentId, { fy, from, to, mode } = {}) {
      const match = { tenantId, studentId };
      if (fy) match.fy = fy;
      if (mode) match.$or = [{ mode }, { "payments.mode": mode }];
      if (from || to) {
        match.issuedAt = {};
        if (from) match.issuedAt.$gte = istStartOfDay(from);
        if (to) match.issuedAt.$lt = istStartOfDay(addDaysToDateString(to, 1));
      }
      const rows = await Receipt.find(match)
        .sort({ issuedAt: -1, seq: -1 })
        .limit(500)
        .lean();
      const marks = await ReceiptCancellation.find({
        tenantId,
        receiptId: { $in: rows.map((r) => r._id) },
        status: { $in: ["requested", "cancelled"] },
      }).lean();
      const byReceipt = new Map(marks.map((m) => [String(m.receiptId), m]));
      return rows.map((r) => {
        const c = byReceipt.get(String(r._id));
        return {
          ...r,
          status: !c
            ? "valid"
            : c.status === "cancelled"
              ? "cancelled"
              : "cancel_requested",
          cancellation: c ?? null,
        };
      });
    },
    // Fees Database: payment lines of every receipt that still counts, for many students at once.
    async linesForStudents(tenantId, studentIds, fy) {
      const gone = await cancelledReceiptIds(tenantId);
      return Receipt.find({
        tenantId,
        fy,
        studentId: { $in: studentIds },
        _id: { $nin: gone },
      })
        .select("studentId kind lines issuedAt")
        .lean();
    },
    /** Filtered, paginated list for the Receipts screens, plus totals of the receipts that count. */
    async list({ tenantId, from, to, kind, mode, q, status, page, pageSize }) {
      const match = { tenantId };
      if (from || to) {
        match.issuedAt = {};
        if (from) match.issuedAt.$gte = istStartOfDay(from);
        if (to) match.issuedAt.$lt = istStartOfDay(addDaysToDateString(to, 1));
      }
      if (kind) match.kind = kind;
      if (mode) match.$and = [{ $or: [{ mode }, { "payments.mode": mode }] }];
      if (q?.trim()) {
        const rx = { $regex: escapeRegex(q.trim()), $options: "i" };
        match.$or = [
          { number: rx },
          { "student.name": rx },
          { "student.admissionNo": rx },
        ];
        // A receipt keeps the name the student had on the day. So also find the students whose
        // CURRENT name or scholar number matches, and include all their receipts.
        const now = await Student.find({
          tenantId,
          $or: [
            { nameLower: { $regex: escapeRegex(q.trim().toLowerCase()) } },
            { admissionNo: rx },
          ],
        })
          .select("_id")
          .limit(200)
          .lean();
        if (now.length)
          match.$or.push({ studentId: { $in: now.map((x) => x._id) } });
      }
      const cancelled = await cancelledReceiptIds(tenantId);
      const pendingRows = await ReceiptCancellation.find({
        tenantId,
        status: "requested",
      })
        .select("receiptId")
        .lean();
      const rowMatch = { ...match };
      if (status === "cancelled") rowMatch._id = { $in: cancelled };
      else if (status === "valid") rowMatch._id = { $nin: cancelled };
      const [rows, total, groups] = await Promise.all([
        Receipt.find(rowMatch)
          .sort({ issuedAt: -1, seq: -1 })
          .skip((page - 1) * pageSize)
          .limit(pageSize)
          .lean(),
        Receipt.countDocuments(rowMatch),
        Receipt.aggregate([
          { $match: { ...match, _id: { $nin: cancelled } } },
          ...SPLIT_STAGES,
          {
            $group: {
              _id: { kind: "$kind", mode: "$pay.mode" },
              paise: { $sum: "$pay.amountPaise" },
              // a split receipt is one receipt: count it once (on its first payment row)
              count: { $sum: { $cond: [{ $eq: ["$payIdx", 0] }, 1, 0] } },
            },
          },
        ]),
      ]);
      const cancelledSet = new Set(cancelled.map(String));
      const pendingSet = new Set(pendingRows.map((r) => String(r.receiptId)));
      const rejections = await latestRejections(
        tenantId,
        rows
          .map((r) => r._id)
          .filter(
            (id) =>
              !cancelledSet.has(String(id)) && !pendingSet.has(String(id)),
          ),
      );
      return {
        rows: rows.map((r) => ({
          ...r,
          rejection: rejections.get(String(r._id)) ?? null,
          status: cancelledSet.has(String(r._id))
            ? "cancelled"
            : pendingSet.has(String(r._id))
              ? "cancel_requested"
              : "valid",
        })),
        total,
        groups: groups.map((g) => ({
          ...g._id,
          paise: g.paise,
          count: g.count,
        })),
      };
    },
    /** All rows for the Excel export (same filters, newest first), capped by the caller. */
    async listAll({ tenantId, from, to, kind, mode, q, status, limit }) {
      const out = await this.list({
        tenantId,
        from,
        to,
        kind,
        mode,
        q,
        status,
        page: 1,
        pageSize: limit,
      });
      return out.rows;
    },
    /**
     * A Cashier asks for a receipt to be cancelled (waits for approval, built in Step 8).
     * Returns null when the receipt is already cancelled or already has an open request.
     */
    async requestCancel({ tenantId, receipt, reason, user, audit }) {
      const session = await mongoose.startSession();
      try {
        let result = null;
        await session.withTransaction(async () => {
          const live = await ReceiptCancellation.findOne({
            tenantId,
            receiptId: receipt._id,
            status: { $in: ["requested", "cancelled"] },
          })
            .session(session)
            .lean();
          if (live) {
            result = null;
            return;
          }
          const [created] = await ReceiptCancellation.create(
            [
              {
                tenantId,
                receiptId: receipt._id,
                studentId: receipt.studentId,
                receiptNumber: receipt.number,
                status: "requested",
                reason,
                requestedBy: user.id,
                requestedByName: user.name,
                requestedAt: new Date(),
              },
            ],
            { session },
          );
          if (audit) await audit(created.toObject(), session);
          result = created.toObject();
        });
        return result;
      } finally {
        await session.endSession();
      }
    },
    /** Cancellation requests with the receipt's facts, newest first (Approvals screen). */
    async listCancellations({ tenantId, status, page, pageSize }) {
      const match = { tenantId, ...(status ? { status } : {}) };
      const [rows, total] = await Promise.all([
        ReceiptCancellation.find(match)
          .sort({ createdAt: -1 })
          .skip((page - 1) * pageSize)
          .limit(pageSize)
          .lean(),
        ReceiptCancellation.countDocuments(match),
      ]);
      const receipts = rows.length
        ? await Receipt.find({
            tenantId,
            _id: { $in: rows.map((r) => r.receiptId) },
          })
            .select(
              "number kind mode payments totalPaise issuedAt student cashierName",
            )
            .lean()
        : [];
      const byId = new Map(receipts.map((r) => [String(r._id), r]));
      return {
        rows: rows.map((c) => ({
          ...c,
          receipt: byId.get(String(c.receiptId)) ?? null,
        })),
        total,
      };
    },
    countPendingCancellations: (tenantId) =>
      ReceiptCancellation.countDocuments({ tenantId, status: "requested" }),
    /**
     * The Principal decides a request. Only a still-"requested" record can be decided, so a
     * double click or two tabs cannot decide it twice (returns null then).
     */
    async decideCancellation({ tenantId, id, decision, note, user, audit }) {
      const session = await mongoose.startSession();
      try {
        let result = null;
        await session.withTransaction(async () => {
          const saved = await ReceiptCancellation.findOneAndUpdate(
            { tenantId, _id: id, status: "requested" },
            {
              $set: {
                status: decision === "approve" ? "cancelled" : "rejected",
                decidedBy: String(user.id),
                decidedByName: user.name,
                decidedAt: new Date(),
                ...(note ? { decisionNote: note } : {}),
              },
            },
            { returnDocument: "after", session },
          ).lean();
          if (!saved) return;
          if (audit) await audit(saved, session);
          result = saved;
        });
        return result;
      } finally {
        await session.endSession();
      }
    },
    /**
     * The Admin cancels directly (no extra approval). If the Cashier had already asked, that
     * request is the one that becomes "cancelled". Returns null if it is already cancelled.
     */
    async cancelDirect({ tenantId, receipt, reason, user, audit }) {
      const session = await mongoose.startSession();
      try {
        let result = null;
        await session.withTransaction(async () => {
          const live = await ReceiptCancellation.findOne({
            tenantId,
            receiptId: receipt._id,
            status: { $in: ["requested", "cancelled"] },
          })
            .session(session)
            .lean();
          if (live?.status === "cancelled") {
            result = null;
            return;
          }
          const decided = {
            status: "cancelled",
            decidedBy: user.id,
            decidedByName: user.name,
            decidedAt: new Date(),
          };
          let saved;
          if (live) {
            saved = await ReceiptCancellation.findOneAndUpdate(
              { tenantId, _id: live._id },
              { $set: { ...decided, decisionNote: reason } },
              { returnDocument: "after", session },
            ).lean();
          } else {
            const [created] = await ReceiptCancellation.create(
              [
                {
                  tenantId,
                  receiptId: receipt._id,
                  studentId: receipt.studentId,
                  receiptNumber: receipt.number,
                  reason,
                  ...decided,
                },
              ],
              { session },
            );
            saved = created.toObject();
          }
          if (audit) await audit(saved, session);
          result = saved;
        });
        return result;
      } finally {
        await session.endSession();
      }
    },
  };
}
