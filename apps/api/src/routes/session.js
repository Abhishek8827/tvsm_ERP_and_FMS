import { Router } from "express";
import { z } from "zod";
import { getFinancialYear, todayIst } from "@erp/shared";
import { requirePermission } from "../middleware/requirePermission.js";
import { recordAudit } from "../services/audit.js";
import { assertPin } from "../services/pinCheck.js";
import { buildCashbook } from "../services/cashbook.js";
import { buildFeeRows } from "../services/feesDatabase.js";
import {
  buildCarry,
  closeChecks,
  dayAfterFy,
  fyEndDate,
  nextFy,
} from "../services/sessionClose.js";
import { AppError } from "../utils/errors.js";

const fyParam = z.string().regex(/^\d{4}-\d{2}$/, "Bad year");
const closeBody = z.object({
  fy: fyParam,
  confirmText: z.string().trim(), // the Admin types the year, e.g. 2026-27
  pin: z.string().regex(/^\d{4}$/, "The PIN is 4 digits"),
});
const HOUR = 3_600_000;

/**
 * Sessions (financial years). Admin runs the year-end close; the Principal can look.
 * Closing writes the unpaid fees of the year into the next year as Old Fees (one per student per
 * school/bus), keeps a snapshot of the 31 March balances and locks the year. Nothing is deleted
 * or edited in the closed year. Every close has its own closeId and progress is audited. As soon
 * as it starts the year takes no more financial writes (so the carried amounts cannot go stale);
 * re-running a close that stopped half way resumes the same operation: Old Fee charges are added
 * only if missing, and a database index stops the same source from being carried twice. The year
 * is marked closed only after every step has succeeded.
 */
export function sessionRouter(deps, authenticate) {
  const router = Router();
  const admin = [authenticate, requirePermission("session.close")];
  const view = [authenticate, requirePermission("session.view")];
  const wrap = (fn) => async (req, res, next) => {
    try {
      await fn(req, res);
    } catch (err) {
      next(err);
    }
  };

  async function lastBackupAgeHours(tenantId) {
    const { rows } = await deps.auditStore.list({
      tenantId,
      filters: { entity: "backup", action: "create" },
      page: 1,
      pageSize: 1,
    });
    return rows[0]?.at
      ? (Date.now() - new Date(rows[0].at).getTime()) / HOUR
      : null;
  }

  /** Cash / bank / petty / transport balances at the end of the year (= the next 1 April opening). */
  async function balanceSnapshot(tenantId, fy) {
    const day = dayAfterFy(fy);
    const settings = await deps.cashbookStore.getSettings(tenantId);
    const [raw, banks] = await Promise.all([
      deps.cashbookStore.gather(tenantId, day, settings),
      deps.moneyStore.listBanks(tenantId),
    ]);
    const cb = buildCashbook({ date: day, banks, settings, ...raw });
    return {
      cashPaise: cb.cash.openingPaise,
      pettyPaise: raw.opening?.petty ?? 0,
      banks: cb.online.banks.map((b) => ({
        bankId: b.id,
        name: b.name,
        paise: b.openingPaise,
      })),
      transportPaise: cb.transport.openingPaise,
    };
  }

  async function review(tenantId, fy) {
    const toFy = nextFy(fy);
    const [openFys, pending, ageHours, nextStructure, rows] = await Promise.all(
      [
        deps.sessionStore.openFys(tenantId),
        deps.sessionStore.pendingCounts(tenantId),
        lastBackupAgeHours(tenantId),
        deps.feeStore.get(tenantId, toFy),
        buildFeeRows({ deps, tenantId, fy, filters: {}, asOf: fyEndDate(fy) }),
      ],
    );
    const carry = buildCarry({ rows, toFy });
    const conflicts = await deps.chargeStore.carryConflicts(
      tenantId,
      toFy,
      carry.items,
    );
    const checks = closeChecks({
      fy,
      today: todayIst(),
      openFys,
      backupAgeHours: ageHours,
      pendingCancellations: pending.pendingCancellations,
      pendingVouchers: pending.pendingVouchers,
      hasNextStructure: !!nextStructure,
      carryConflicts: conflicts,
    });
    return { toFy, checks, carry };
  }

  router.get(
    "/session",
    ...view,
    wrap(async (req, res) => {
      const tenantId = req.user.tenantId;
      const nowFy = getFinancialYear(new Date());
      await deps.sessionStore.ensure(tenantId, nowFy);
      const sessions = await deps.sessionStore.list(tenantId);
      const open = sessions.filter((s) => s.status === "open").map((s) => s.fy);
      const current = [...open].sort()[0] ?? nowFy; // the oldest open year is the one to close next
      res.json({
        calendarFy: nowFy,
        currentFy: current,
        nextFy: nextFy(current),
        endsOn: fyEndDate(current),
        sessions: sessions.map((s) => ({
          fy: s.fy,
          status: s.status,
          closedAt: s.closedAt ?? null,
          closedByName: s.closedByName ?? null,
          summary: s.summary ?? null,
          closing: s.closing
            ? {
                stage: s.closing.stage,
                error: s.closing.error ?? null,
                startedAt: s.closing.startedAt,
              }
            : null,
        })),
      });
    }),
  );

  router.get(
    "/session/preview",
    ...view,
    wrap(async (req, res) => {
      const fy = fyParam.parse(req.query.fy);
      const tenantId = req.user.tenantId;
      const s = await deps.sessionStore.ensure(tenantId, fy);
      if (s.status === "closed")
        throw new AppError("SESSION_CLOSED", 409, `${fy} is already closed.`);
      const { toFy, checks, carry } = await review(tenantId, fy);
      res.json({
        fy,
        toFy,
        endsOn: fyEndDate(fy),
        checks,
        ready: checks.every((c) => c.ok),
        carry: carry.totals,
      });
    }),
  );

  router.post(
    "/session/close",
    ...admin,
    wrap(async (req, res) => {
      const body = closeBody.parse(req.body);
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
      // The Settings PIN is the second lock on this one-way action.
      await assertPin(deps, tenantId, body.pin);

      const session = await deps.sessionStore.ensure(tenantId, body.fy);
      if (session.status === "closed")
        throw new AppError(
          "SESSION_CLOSED",
          409,
          `${body.fy} is already closed.`,
        );
      const { toFy, checks, carry } = await review(tenantId, body.fy);
      const failed = checks.filter((c) => !c.ok);
      if (failed.length)
        throw new AppError(
          "CLOSE_NOT_READY",
          409,
          `Not ready to close: ${failed.map((c) => c.label).join("; ")}.`,
          {
            checks: failed.map((c) => c.key),
          },
        );

      const begun = await deps.sessionStore.beginClose({
        tenantId,
        fy: body.fy,
        user: req.user,
      });
      if (begun.state === "closed")
        throw new AppError(
          "SESSION_CLOSED",
          409,
          `${body.fy} is already closed.`,
        );
      if (begun.state === "busy")
        throw new AppError(
          "CLOSE_IN_PROGRESS",
          409,
          `${body.fy} is being closed right now. Wait a minute and check the Session page.`,
        );
      const { closeId } = begun;
      const progress = (stage, extra = {}) =>
        recordAudit(deps, req, {
          action: "update",
          entity: "session_close",
          entityId: body.fy,
          newValue: { fy: body.fy, toFy, closeId, stage, ...extra },
          reason: `Session ${body.fy} close ${stage}`,
        });
      let closed;
      let written;
      try {
        await progress("started", {
          resumed: begun.resumed,
          items: carry.items.length,
        });
        // 1) the next year gets its Old Fees (add-only; each is linked to this close, and the
        //    database refuses a second carry of the same student/head from the same year)
        await deps.sessionStore.ensure(tenantId, toFy);
        written = await deps.chargeStore.postCarry(
          tenantId,
          toFy,
          carry.items,
          {
            fromFy: body.fy,
            closeId,
          },
        );
        if (written !== carry.items.length)
          throw new AppError(
            "CARRY_MISMATCH",
            409,
            `Expected ${carry.items.length} carried fees but found ${written}. Nothing was marked closed.`,
          );
        await deps.sessionStore.setStage({
          tenantId,
          fy: body.fy,
          closeId,
          stage: "carried",
          carried: written,
        });
        // 1b) advance the families paid and did not use (insert-only; a retry adds what is missing)
        const advanceWritten = await deps.advanceStore.postCarry(
          tenantId,
          toFy,
          carry.advanceItems,
          { fromFy: body.fy, closeId },
        );
        if (advanceWritten !== carry.advanceItems.length)
          throw new AppError(
            "CARRY_MISMATCH",
            409,
            `Expected ${carry.advanceItems.length} carried advances but found ${advanceWritten}. Nothing was marked closed.`,
          );
        await progress("carried", {
          carried: written,
          advances: advanceWritten,
        });
        // 2) the snapshot, then the lock. Only one request can win this step.
        const balances = await balanceSnapshot(tenantId, body.fy);
        closed = await deps.sessionStore.markClosed({
          tenantId,
          fy: body.fy,
          closeId,
          user: req.user,
          summary: {
            students: carry.totals.students,
            schoolCarryPaise: carry.totals.schoolCarryPaise,
            transportCarryPaise: carry.totals.transportCarryPaise,
            carryCharges: carry.totals.carryCharges,
            advanceCarryPaise: carry.totals.advancePaise,
            advanceStudents: carry.totals.advanceStudents,
            balances,
          },
        });
        if (!closed)
          throw new AppError(
            "SESSION_CLOSED",
            409,
            `${body.fy} is already closed.`,
          );
      } catch (err) {
        // The year stays frozen and the same close can be run again (it resumes this closeId).
        await deps.sessionStore
          .setStage({
            tenantId,
            fy: body.fy,
            closeId,
            stage: "failed",
            error: err?.message,
          })
          .catch(() => {});
        await progress("failed", {
          error: String(err?.message ?? err).slice(0, 200),
        }).catch(() => {});
        throw err;
      }
      await recordAudit(deps, req, {
        action: "update",
        entity: "session_close",
        entityId: body.fy,
        newValue: {
          fy: body.fy,
          toFy,
          closeId,
          stage: "closed",
          newCharges: written,
          ...closed.summary,
        },
        reason: `Session ${body.fy} closed; unpaid fees carried to ${toFy} as Old Fees`,
      });
      res.json({
        fy: body.fy,
        toFy,
        status: "closed",
        newCharges: written,
        summary: closed.summary,
      });
    }),
  );

  return router;
}
