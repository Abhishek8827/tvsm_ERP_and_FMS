import { Router } from "express";
import { z } from "zod";
import { CLASS_KEYS, STREAMS } from "@erp/shared";
import { requirePermission } from "../middleware/requirePermission.js";
import { recordAudit } from "../services/audit.js";
import { assertPin } from "../services/pinCheck.js";
import { postPlans } from "../services/feePlan.js";
import {
  OUTCOME_LABEL,
  buildPlan,
  decisionProblem,
  promotionChecks,
} from "../services/promotion.js";
import { nextFy } from "../services/sessionClose.js";
import { AppError } from "../utils/errors.js";

const fyParam = z.string().regex(/^\d{4}-\d{2}$/, "Bad year");
const idParam = z.string().regex(/^[a-f0-9]{24}$/, "Bad id");
const OUTCOMES = Object.keys(OUTCOME_LABEL);
const listQuery = z.object({
  fy: fyParam,
  classKey: z.enum(CLASS_KEYS).optional(),
  section: z.string().trim().max(10).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(100),
});
const saveBody = z.object({
  fy: fyParam,
  decisions: z
    .array(
      z.object({
        studentId: idParam,
        outcome: z.enum(OUTCOMES).nullable(), // null = take the call back
        toStream: z.enum(STREAMS).nullish(),
      }),
    )
    .min(1)
    .max(500),
});
const applyBody = z.object({
  fy: fyParam,
  confirmText: z.string().trim(), // the Admin types the year, e.g. 2026-27
  pin: z.string().regex(/^\d{4}$/, "The PIN is 4 digits"),
});
const CHUNK = 10;

/**
 * Year-end promotion. Admin marks every active student (Promote / Keep / Passed out / Left
 * without TC), then applies once the old year is closed. Principal can only look.
 *  - GET  /promotion?fy=                the students with their outcome (paged, by class)
 *  - PUT  /promotion/decisions          save or take back calls (a draft, until applied)
 *  - GET  /promotion/preview?fy=        the checklist and what will happen
 *  - POST /promotion/apply              typed year + Settings PIN; resumable and never double-moves
 */
export function promotionRouter(deps, authenticate) {
  const router = Router();
  const admin = [authenticate, requirePermission("promotion.manage")];
  const view = [authenticate, requirePermission("promotion.view")];
  const wrap = (fn) => async (req, res, next) => {
    try {
      await fn(req, res);
    } catch (err) {
      next(err);
    }
  };

  /**
   * Everything the screens need. Students already moved by this promotion (they have a log
   * entry) are left out of the plan, so a resumed run never re-checks or re-moves them.
   */
  async function load(tenantId, fy) {
    const toFy = nextFy(fy);
    const [active, decisions, run, sessions, logged, setup] = await Promise.all(
      [
        deps.promotionStore.activeStudents(tenantId, fy),
        deps.promotionStore.decisions(tenantId, fy),
        deps.promotionStore.getRun(tenantId, fy),
        deps.sessionStore.list(tenantId),
        deps.promotionStore.loggedStudentIds(tenantId, fy),
        deps.classSetupStore?.get(tenantId), // the school's own classes decide who is promoted or passes out
      ],
    );
    const status = (f) => sessions.find((r) => r.fy === f)?.status ?? null;
    const loggedSet = new Set(logged.map(String));
    return {
      setup,
      toFy,
      active,
      students: active.filter((s) => !loggedSet.has(String(s._id))),
      loggedSet,
      decisions,
      run,
      fromClosed: status(fy) === "closed",
      nextOpen: status(toFy) === "open",
    };
  }
  const countsOf = (plan) => ({ ...plan.counts, unmarked: plan.unmarked.length, invalid: plan.invalid.length }); // prettier-ignore

  router.get(
    "/promotion",
    ...view,
    wrap(async (req, res) => {
      const q = listQuery.parse(req.query);
      const tenantId = req.user.tenantId;
      const { toFy, active, students, decisions, run, fromClosed, setup } =
        await load(tenantId, q.fy);
      const plan = buildPlan({ students, decisions, setup });
      const byId = new Map(decisions.map((d) => [String(d.studentId), d]));
      const invalid = new Map(
        plan.invalid.map((x) => [String(x.student._id), x.message]),
      );
      const filtered = active.filter(
        (s) =>
          (!q.classKey || s.classKey === q.classKey) &&
          (!q.section || s.section === q.section),
      );
      const rows = filtered
        .slice((q.page - 1) * q.limit, q.page * q.limit)
        .map((s) => {
          const d = byId.get(String(s._id));
          return {
            id: String(s._id),
            admissionNo: s.admissionNo,
            name: s.name,
            classKey: s.classKey,
            section: s.section ?? null,
            stream: s.stream ?? null,
            outcome: d?.outcome ?? null,
            toStream: d?.toStream ?? null,
            problem: invalid.get(String(s._id)) ?? null,
          };
        });
      res.json({
        fy: q.fy,
        toFy,
        fromClosed,
        applied: run?.status === "applied",
        run: run
          ? {
              status: run.status,
              finishedAt: run.finishedAt ?? null,
              counts: run.counts,
            }
          : null,
        counts:
          run?.status === "applied"
            ? { ...run.counts, unmarked: 0, invalid: 0 }
            : countsOf(plan),
        total: filtered.length,
        page: q.page,
        limit: q.limit,
        rows,
      });
    }),
  );

  router.put(
    "/promotion/decisions",
    ...admin,
    wrap(async (req, res) => {
      const body = saveBody.parse(req.body);
      const tenantId = req.user.tenantId;
      const run = await deps.promotionStore.getRun(tenantId, body.fy);
      if (run && run.status !== 'failed')
        throw new AppError('PROMOTION_STARTED', 409, `${body.fy} is already promoted or being promoted. Outcomes cannot change.`); // prettier-ignore
      const students = await deps.promotionStore.activeStudents(
        tenantId,
        body.fy,
      );
      const setup = await deps.classSetupStore?.get(tenantId);
      const byId = new Map(students.map((s) => [String(s._id), s]));
      const save = [];
      const clear = [];
      const problems = [];
      for (const d of body.decisions) {
        const s = byId.get(d.studentId);
        if (!s) {
          problems.push({
            studentId: d.studentId,
            message: "Not an active student",
          });
          continue;
        }
        if (d.outcome === null) {
          clear.push(d.studentId);
          continue;
        }
        const why = decisionProblem(s, d, setup);
        if (why) problems.push({ studentId: d.studentId, message: why });
        else
          save.push({
            studentId: d.studentId,
            outcome: d.outcome,
            toStream: d.toStream ?? null,
          });
      }
      // All or nothing: one bad row and nothing is saved, so the screen never half-saves.
      if (problems.length)
        throw new AppError('BAD_OUTCOMES', 422, `${problems.length} outcome(s) are not allowed.`, { problems }); // prettier-ignore
      await deps.promotionStore.saveDecisions({ tenantId, fromFy: body.fy, rows: save, user: req.user }); // prettier-ignore
      if (clear.length)
        await deps.promotionStore.clearDecisions({
          tenantId,
          fromFy: body.fy,
          studentIds: clear,
        });
      res.json({ saved: save.length, cleared: clear.length });
    }),
  );

  router.get(
    "/promotion/preview",
    ...view,
    wrap(async (req, res) => {
      const { fy } = z.object({ fy: fyParam }).parse(req.query);
      const tenantId = req.user.tenantId;
      const l = await load(tenantId, fy);
      const plan = buildPlan({
        students: l.students,
        decisions: l.decisions,
        setup: l.setup,
      });
      const checks = promotionChecks({
        fromFy: fy,
        toFy: l.toFy,
        fromClosed: l.fromClosed,
        nextOpen: l.nextOpen,
        alreadyApplied: l.run?.status === "applied",
        plan,
      });
      res.json({
        fy,
        toFy: l.toFy,
        ready: checks.every((c) => c.ok),
        checks,
        counts: countsOf(plan),
        unmarked: plan.unmarked.slice(0, 50).map((s) => ({ id: String(s._id), admissionNo: s.admissionNo, name: s.name, classKey: s.classKey })), // prettier-ignore
        invalid: plan.invalid.slice(0, 50).map((x) => ({ id: String(x.student._id), admissionNo: x.student.admissionNo, name: x.student.name, message: x.message })), // prettier-ignore
      });
    }),
  );

  router.post(
    "/promotion/apply",
    ...admin,
    wrap(async (req, res) => {
      const body = applyBody.parse(req.body);
      const tenantId = req.user.tenantId;
      if (body.confirmText !== body.fy)
        throw new AppError(
          "CONFIRM_MISMATCH",
          422,
          `Type ${body.fy} exactly to confirm.`,
          {
            confirmText: `Type ${body.fy}`,
          },
        );
      await assertPin(deps, tenantId, body.pin);

      const l = await load(tenantId, body.fy);
      // `l.students` leaves out students this run already moved, so a resumed run only does the rest.
      const plan = buildPlan({
        students: l.students,
        decisions: l.decisions,
        setup: l.setup,
      });
      const checks = promotionChecks({
        fromFy: body.fy,
        toFy: l.toFy,
        fromClosed: l.fromClosed,
        nextOpen: l.nextOpen,
        alreadyApplied: l.run?.status === "applied",
        plan,
      });
      const failed = checks.filter((c) => !c.ok);
      if (failed.length)
        throw new AppError('PROMOTION_NOT_READY', 409, `Not ready: ${failed.map((c) => c.label).join('; ')}.`, { checks: failed.map((c) => c.key) }); // prettier-ignore

      const begun = await deps.promotionStore.beginRun({ tenantId, fromFy: body.fy, toFy: l.toFy, user: req.user }); // prettier-ignore
      if (begun.state === "applied")
        throw new AppError(
          "PROMOTION_DONE",
          409,
          `${body.fy} is already promoted.`,
        );
      if (begun.state === 'busy')
        throw new AppError('PROMOTION_IN_PROGRESS', 409, 'A promotion is running right now. Wait a minute and check again.'); // prettier-ignore
      const { runId } = begun;
      const audit = (stage, extra = {}) =>
        recordAudit(deps, req, {
          action: "update",
          entity: "promotion",
          entityId: body.fy,
          newValue: { fy: body.fy, toFy: l.toFy, runId, stage, ...extra },
          reason: `Promotion ${body.fy} ${stage}`,
        });
      try {
        await audit("started", {
          students: plan.items.length,
          resumed: begun.resumed,
        });
        let moved = 0;
        for (let i = 0; i < plan.items.length; i += CHUNK) {
          const part = plan.items.slice(i, i + CHUNK);
          const out = await Promise.all(
            part.map(
              (item) =>
              deps.promotionStore.applyOne({ tenantId, fromFy: body.fy, toFy: l.toFy, runId, item, user: req.user }), // prettier-ignore
            ),
          );
          moved += out.filter((x) => x === "moved").length;
          await deps.promotionStore.touchRun({
            tenantId,
            fromFy: body.fy,
            runId,
          });
        }
        // The new year's fees for the students who carry on (class fee by their NEW class; no
        // admission or form fee: that flag was cleared above). Same posting rule as everywhere:
        // only months that have started, add-only, a student the chart cannot price is reported.
        const carrying = await deps.promotionStore.continuingStudents(
          tenantId,
          body.fy,
        );
        const fees = await postPlans({
          deps,
          tenantId,
          students: carrying,
          fy: l.toFy,
        });
        const counts = await deps.promotionStore.countsByOutcome(
          tenantId,
          body.fy,
        );
        const feeSummary = { students: fees.students, posted: fees.posted, newCharges: fees.newCharges, skipped: fees.skipped.length }; // prettier-ignore
        await deps.promotionStore.finishRun({ tenantId, fromFy: body.fy, runId, counts, fees: feeSummary }); // prettier-ignore
        await audit("applied", { moved, counts, fees: feeSummary });
        res.json({ fy: body.fy, toFy: l.toFy, status: 'applied', moved, counts, fees: { ...feeSummary, skippedStudents: fees.skipped.slice(0, 50) } }); // prettier-ignore
      } catch (err) {
        await deps.promotionStore.failRun({ tenantId, fromFy: body.fy, runId, error: err?.message }).catch(() => {}); // prettier-ignore
        await audit("failed", {
          error: String(err?.message ?? err).slice(0, 200),
        }).catch(() => {});
        if (err?.code === "STUDENT_CHANGED")
          throw new AppError("STUDENT_CHANGED", 409, err.message);
        throw err;
      }
    }),
  );

  return router;
}
