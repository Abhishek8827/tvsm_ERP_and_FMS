import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { Counter } from "../models/Counter.js";
import { PromotionDecision } from "../models/PromotionDecision.js";
import { PromotionLog } from "../models/PromotionLog.js";
import { PromotionRun } from "../models/PromotionRun.js";
import { Student } from "../models/Student.js";

const isDuplicateKey = (e) => e?.code === 11000;
const isRetryable = (e) =>
  e?.hasErrorLabel?.("TransientTransactionError") === true;

async function inTxn(fn) {
  let last;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const session = await mongoose.startSession();
    try {
      let result;
      await session.withTransaction(async () => {
        result = await fn(session);
      });
      return result;
    } catch (err) {
      last = err;
      if (!isRetryable(err)) throw err;
    } finally {
      await session.endSession();
    }
  }
  throw last;
}

/** The update for the "after" state. An empty section / stream is removed, not stored as null. */
const updateFor = (a, fromFy) => ({
  $set: {
    classKey: a.classKey,
    status: a.status,
    inactiveReason: a.inactiveReason ?? null,
    isNewAdmission: a.isNewAdmission,
    ...(a.status === "inactive" ? { leftAt: new Date(), leftFy: fromFy } : {}),
    ...(a.section ? { section: a.section } : {}),
    ...(a.stream ? { stream: a.stream } : {}),
  },
  ...(!a.section || !a.stream
    ? {
        $unset: {
          ...(!a.section ? { section: 1 } : {}),
          ...(!a.stream ? { stream: 1 } : {}),
        },
      }
    : {}),
});

/** Database side of the year-end promotion. The rules live in services/promotion.js. */
export function makePromotionStore() {
  return {
    /** Every ACTIVE student (a TC student is already inactive and not part of this). */
    activeStudents(tenantId, fromFy) {
      return Student.find({
        tenantId,
        status: "active",
        // A child admitted for a later session is not part of this year's promotion.
        ...(fromFy ? { feeStartSession: { $not: { $gt: fromFy } } } : {}),
      })
        .select(
          "admissionNo name classKey section stream status inactiveReason isNewAdmission",
        )
        .sort({ classKey: 1, section: 1, nameLower: 1 })
        .lean();
    },
    async loggedStudentIds(tenantId, fromFy) {
      const rows = await PromotionLog.find({ tenantId, fromFy })
        .select("studentId")
        .lean();
      return rows.map((r) => r.studentId);
    },
    decisions(tenantId, fromFy) {
      return PromotionDecision.find({ tenantId, fromFy }).lean();
    },
    /** Saves the Admin's calls (add or change). Rows are {studentId, outcome, toStream}. */
    async saveDecisions({ tenantId, fromFy, rows, user }) {
      if (!rows.length) return 0;
      const res = await PromotionDecision.bulkWrite(
        rows.map((r) => ({
          updateOne: {
            filter: { tenantId, fromFy, studentId: r.studentId },
            update: {
              $set: {
                outcome: r.outcome,
                toStream: r.toStream ?? null,
                decidedBy: user.id,
                decidedByName: user.name,
              },
            },
            upsert: true,
          },
        })),
        { ordered: false },
      );
      return res.upsertedCount + res.matchedCount;
    },
    async clearDecisions({ tenantId, fromFy, studentIds }) {
      await PromotionDecision.deleteMany({
        tenantId,
        fromFy,
        studentId: { $in: studentIds },
      });
    },
    getRun(tenantId, fromFy) {
      return PromotionRun.findOne({ tenantId, fromFy }).lean();
    },
    /**
     * Starts (or resumes) the one run for this year. { state: 'started', runId, resumed } |
     * { state: 'busy' } (another request is applying right now) | { state: 'applied' }.
     */
    async beginRun({ tenantId, fromFy, toFy, user }) {
      const now = new Date();
      const stale = new Date(now.getTime() - 10 * 60_000);
      const cur = await PromotionRun.findOne({ tenantId, fromFy }).lean();
      if (cur?.status === "applied") return { state: "applied" };
      if (!cur) {
        try {
          const runId = randomUUID();
          await PromotionRun.create({
            tenantId,
            fromFy,
            toFy,
            runId,
            status: "applying",
            startedBy: user.id,
            startedByName: user.name,
            startedAt: now,
            updatedAt: now,
          });
          return { state: "started", runId, resumed: false };
        } catch (err) {
          if (isDuplicateKey(err)) return { state: "busy" };
          throw err;
        }
      }
      const won = await PromotionRun.findOneAndUpdate(
        {
          tenantId,
          fromFy,
          status: { $ne: "applied" },
          $or: [{ status: "failed" }, { updatedAt: { $lt: stale } }],
        },
        { $set: { status: "applying", updatedAt: now, error: null } },
        { returnDocument: "after" },
      ).lean();
      return won
        ? { state: "started", runId: cur.runId, resumed: true }
        : { state: "busy" };
    },
    touchRun({ tenantId, fromFy, runId }) {
      return PromotionRun.updateOne(
        { tenantId, fromFy, runId },
        { $set: { updatedAt: new Date() } },
      );
    },
    failRun({ tenantId, fromFy, runId, error }) {
      return PromotionRun.updateOne(
        { tenantId, fromFy, runId },
        {
          $set: {
            status: "failed",
            updatedAt: new Date(),
            error: String(error).slice(0, 300),
          },
        },
      );
    },
    finishRun({ tenantId, fromFy, runId, counts, fees }) {
      return PromotionRun.updateOne(
        { tenantId, fromFy, runId, status: "applying" },
        {
          $set: {
            status: "applied",
            finishedAt: new Date(),
            updatedAt: new Date(),
            counts,
            fees,
          },
        },
      );
    },
    /**
     * Moves ONE student, atomically: the log entry and the student change succeed together or not
     * at all. The log's unique index and the "still in the class it was" filter mean a student is
     * moved once, however many times the run is repeated. Returns 'moved' or 'already'.
     */
    applyOne({ tenantId, fromFy, toFy, runId, item, user }) {
      const { student, outcome, before, after } = item;
      return inTxn(async (session) => {
        // The same per-student lock receipts and TCs take, so a payment and a promotion queue up.
        await Counter.updateOne(
          { tenantId, key: `lock:${student._id}` },
          { $inc: { seq: 1 } },
          { upsert: true, session },
        );
        const logged = await PromotionLog.findOne({
          tenantId,
          fromFy,
          studentId: student._id,
        })
          .session(session)
          .lean();
        if (logged) return "already";
        await PromotionLog.create(
          [
            {
              tenantId,
              fromFy,
              toFy,
              runId,
              studentId: student._id,
              admissionNo: student.admissionNo,
              name: student.name,
              outcome,
              before,
              after,
              by: user.id,
              byName: user.name,
            },
          ],
          { session },
        );
        const res = await Student.updateOne(
          {
            tenantId,
            _id: student._id,
            classKey: before.classKey,
            status: "active",
          },
          updateFor(after, fromFy),
          { session },
        );
        if (res.matchedCount !== 1) {
          // The student changed class or left while the Admin was deciding: stop, do not guess.
          const err = new Error(`${student.name} (SCH. ${student.admissionNo}) changed since the list was made. Reload and try again.`); // prettier-ignore
          err.code = "STUDENT_CHANGED";
          throw err;
        }
        return "moved";
      });
    },
    /** Students that carry on into the next year (promoted or kept), full records for fee posting. */
    async continuingStudents(tenantId, fromFy) {
      const logs = await PromotionLog.find({
        tenantId,
        fromFy,
        outcome: { $in: ["promote", "keep"] },
      })
        .select("studentId")
        .lean();
      return Student.find({
        tenantId,
        _id: { $in: logs.map((l) => l.studentId) },
      }).lean();
    },
    async countsByOutcome(tenantId, fromFy) {
      const rows = await PromotionLog.aggregate([
        { $match: { tenantId, fromFy } },
        { $group: { _id: "$outcome", n: { $sum: 1 } } },
      ]);
      const out = { promote: 0, keep: 0, passed_out: 0, left_without_tc: 0 };
      for (const r of rows) out[r._id] = r.n;
      return out;
    },
  };
}
