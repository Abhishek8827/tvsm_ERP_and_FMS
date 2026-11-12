import { Router } from 'express';
import { z } from 'zod';
import { getFinancialYear, todayIst } from '@erp/shared';
import { requireRole } from '../middleware/requireRole.js';
import { recordAudit } from '../services/audit.js';
import { buildCashbook } from '../services/cashbook.js';
import { buildFeeRows } from '../services/feesDatabase.js';
import {
  buildCarry,
  closeChecks,
  dayAfterFy,
  fyEndDate,
  nextFy,
} from '../services/sessionClose.js';
import { AppError } from '../utils/errors.js';

const fyParam = z.string().regex(/^\d{4}-\d{2}$/, 'Bad year');
const closeBody = z.object({
  fy: fyParam,
  confirmText: z.string().trim(), // the Admin types the year, e.g. 2026-27
  pin: z.string().regex(/^\d{4}$/, 'The PIN is 4 digits'),
});
const HOUR = 3_600_000;

/**
 * Sessions (financial years). Admin runs the year-end close; the Principal can look.
 * Closing writes the unpaid fees of the year into the next year as Old Fees (one per student per
 * school/bus), keeps a snapshot of the 31 March balances and locks the year. Nothing is deleted
 * or edited in the closed year. Re-running a close that stopped half way is safe: the Old Fee
 * charges are written with "add only if missing".
 */
export function sessionRouter(deps, authenticate) {
  const router = Router();
  const admin = [authenticate, requireRole('admin')];
  const view = [authenticate, requireRole('admin', 'principal')];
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
      filters: { entity: 'backup', action: 'create' },
      page: 1,
      pageSize: 1,
    });
    return rows[0]?.at ? (Date.now() - new Date(rows[0].at).getTime()) / HOUR : null;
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
      banks: cb.online.banks.map((b) => ({ bankId: b.id, name: b.name, paise: b.openingPaise })),
      transportPaise: cb.transport.openingPaise,
    };
  }

  async function review(tenantId, fy) {
    const toFy = nextFy(fy);
    const [openFys, pending, ageHours, nextStructure, rows] = await Promise.all([
      deps.sessionStore.openFys(tenantId),
      deps.sessionStore.pendingCounts(tenantId),
      lastBackupAgeHours(tenantId),
      deps.feeStore.get(tenantId, toFy),
      buildFeeRows({ deps, tenantId, fy, filters: {}, asOf: fyEndDate(fy) }),
    ]);
    const checks = closeChecks({
      fy,
      today: todayIst(),
      openFys,
      backupAgeHours: ageHours,
      pendingCancellations: pending.pendingCancellations,
      pendingVouchers: pending.pendingVouchers,
      hasNextStructure: !!nextStructure,
    });
    const carry = buildCarry({ rows, toFy });
    return { toFy, checks, carry };
  }

  router.get(
    '/session',
    ...view,
    wrap(async (req, res) => {
      const tenantId = req.user.tenantId;
      const nowFy = getFinancialYear(new Date());
      await deps.sessionStore.ensure(tenantId, nowFy);
      const sessions = await deps.sessionStore.list(tenantId);
      const open = sessions.filter((s) => s.status === 'open').map((s) => s.fy);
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
        })),
      });
    }),
  );

  router.get(
    '/session/preview',
    ...view,
    wrap(async (req, res) => {
      const fy = fyParam.parse(req.query.fy);
      const tenantId = req.user.tenantId;
      const s = await deps.sessionStore.ensure(tenantId, fy);
      if (s.status === 'closed')
        throw new AppError('SESSION_CLOSED', 409, `${fy} is already closed.`);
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
    '/session/close',
    ...admin,
    wrap(async (req, res) => {
      const body = closeBody.parse(req.body);
      const tenantId = req.user.tenantId;
      if (body.confirmText !== body.fy)
        throw new AppError('CONFIRM_MISMATCH', 422, `Type ${body.fy} exactly to confirm.`, {
          confirmText: `Type ${body.fy}`,
        });
      // The Settings PIN is the second lock on this one-way action.
      const pin = await deps.settingsLockStore.verify({ tenantId, pin: body.pin });
      if (pin.notSet)
        throw new AppError('PIN_NOT_SET', 409, 'Set the Settings PIN first (System Settings).');
      if (pin.locked)
        throw new AppError(
          'PIN_LOCKED',
          429,
          `Too many wrong tries. Try again in ${pin.minutes} minute(s).`,
        );
      if (pin.wrong)
        throw new AppError(
          'PIN_WRONG',
          403,
          `Wrong PIN. ${pin.triesLeft} ${pin.triesLeft === 1 ? 'try' : 'tries'} left.`,
        );

      const session = await deps.sessionStore.ensure(tenantId, body.fy);
      if (session.status === 'closed')
        throw new AppError('SESSION_CLOSED', 409, `${body.fy} is already closed.`);
      const { toFy, checks, carry } = await review(tenantId, body.fy);
      const failed = checks.filter((c) => !c.ok);
      if (failed.length)
        throw new AppError(
          'CLOSE_NOT_READY',
          409,
          `Not ready to close: ${failed.map((c) => c.label).join('; ')}.`,
          {
            checks: failed.map((c) => c.key),
          },
        );

      // 1) the next year gets its Old Fees (add-only, so a retry after a crash never duplicates)
      await deps.sessionStore.ensure(tenantId, toFy);
      const written = await deps.chargeStore.postBatch(tenantId, toFy, carry.items);
      // 2) the snapshot, then the lock. Only one request can win this step.
      const balances = await balanceSnapshot(tenantId, body.fy);
      const closed = await deps.sessionStore.markClosed({
        tenantId,
        fy: body.fy,
        user: req.user,
        summary: {
          students: carry.totals.students,
          schoolCarryPaise: carry.totals.schoolCarryPaise,
          transportCarryPaise: carry.totals.transportCarryPaise,
          lateFeeDroppedPaise: carry.totals.lateFeeDroppedPaise,
          carryCharges: carry.totals.carryCharges,
          balances,
        },
      });
      if (!closed) throw new AppError('SESSION_CLOSED', 409, `${body.fy} is already closed.`);
      await recordAudit(deps, req, {
        action: 'update',
        entity: 'session_close',
        entityId: body.fy,
        newValue: { fy: body.fy, toFy, newCharges: written, ...closed.summary },
        reason: `Session ${body.fy} closed; unpaid fees carried to ${toFy} as Old Fees`,
      });
      res.json({
        fy: body.fy,
        toFy,
        status: 'closed',
        newCharges: written,
        summary: closed.summary,
      });
    }),
  );

  return router;
}
