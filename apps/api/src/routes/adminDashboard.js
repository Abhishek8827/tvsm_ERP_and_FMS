import { Router } from "express";
import { z } from "zod";
import { CLASS_KEYS, getFinancialYear, todayIst } from "@erp/shared";
import { unclosedYears } from "../services/openDues.js";
import { requirePermission } from "../middleware/requirePermission.js";
import {
  buildFeeRows,
  totalsByKind,
  totalsOf,
} from "../services/feesDatabase.js";
import { summarizeByClass } from "../services/feeSummary.js";
import { lastPlanRun } from "../services/monthlyPlan.js";

/** The school session runs June to March (owner, 2026-10-31): 10 months. */
export function sessionMonths(fy) {
  const start = Number(String(fy).slice(0, 4));
  return [
    ...[6, 7, 8, 9, 10, 11, 12].map(
      (m) => `${start}-${String(m).padStart(2, "0")}`,
    ),
    ...[1, 2, 3].map((m) => `${start + 1}-${String(m).padStart(2, "0")}`),
  ];
}
export const lastDayOf = (month) => {
  const [y, m] = month.split("-").map(Number);
  return `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`;
};
const summaryQuery = z.object({
  month: z
    .string()
    .regex(/^\d{4}-\d{2}$/)
    .optional(),
  status: z.enum(["active", "inactive", "all"]).default("active"),
});

const strengthQuery = z.object({
  status: z.enum(["active", "inactive", "all"]).default("active"),
});

/** Today's receipts split into School / Bus x Cash / Online (everything that is not cash). */
export function collectionFromGroups(groups) {
  const blank = () => ({
    cashPaise: 0,
    onlinePaise: 0,
    totalPaise: 0,
    receipts: 0,
  });
  const out = { school: blank(), bus: blank() };
  for (const g of groups) {
    const t = g.kind === "transport" ? out.bus : out.school;
    if (g.mode === "cash") t.cashPaise += g.paise;
    else t.onlinePaise += g.paise;
    t.totalPaise += g.paise;
    t.receipts += g.count;
  }
  const cashPaise = out.school.cashPaise + out.bus.cashPaise;
  const onlinePaise = out.school.onlinePaise + out.bus.onlinePaise;
  return {
    ...out,
    overall: {
      cashPaise,
      onlinePaise,
      totalPaise: cashPaise + onlinePaise,
      receipts: out.school.receipts + out.bus.receipts,
    },
  };
}

/**
 * Admin / Principal overview: funds, fees, class-wise students and dues, pending approvals.
 * Every number is computed from the real records (nothing typed in). Transfer Certificates
 * are not on it because that module is not built yet - a zero would be a fake number.
 */
export function adminDashboardRouter(deps, authenticate) {
  const router = Router();
  router.get(
    "/dashboard/overview",
    authenticate,
    requirePermission("dashboard.overview"),
    async (req, res, next) => {
      try {
        const tenantId = req.user.tenantId;
        const fy = getFinancialYear(new Date());
        const today = todayIst();
        const [funds, rows, todayReceipts, cancelledToday, unlinked, latest] =
          await Promise.all([
            deps.moneyStore.overview(tenantId),
            buildFeeRows({
              deps,
              tenantId,
              fy,
              filters: { status: "active" },
              asOf: today,
            }),
            deps.receiptStore.list({
              tenantId,
              from: today,
              to: today,
              page: 1,
              pageSize: 1,
            }),
            deps.receiptStore.cancelledOn({ tenantId, date: today }),
            deps.admissionStore?.countUnlinkedPaid(tenantId) ?? 0,
            deps.payrollStore?.latestFinal(tenantId) ?? null,
          ]);
        const latestPayroll = latest
          ? {
              month: latest.month,
              finalizedAt: latest.finalizedAt,
              finalizedByName: latest.finalizedByName ?? null,
            }
          : null;
        const byClass = new Map();
        for (const r of rows) {
          const c = byClass.get(r.classKey) ?? {
            classKey: r.classKey,
            students: 0,
            dueNowPaise: 0,
          };
          c.students += 1;
          c.dueNowPaise += r.dueNowPaise;
          byClass.set(r.classKey, c);
        }
        // B9: older years that still hold fees and are not closed (the screen warns about them).
        const unclosed = await unclosedYears(
          deps,
          tenantId,
          await deps.chargeStore.years(tenantId),
          fy,
        );
        res.json({
          fy,
          unclosedYears: unclosed,
          funds,
          fees: totalsOf(rows),
          // School and Bus apart: billed - collected - rebate = due, so the two rows add up.
          feesByKind: totalsByKind(rows),
          noPlanStudents: rows.filter((r) => !r.planPosted && !r.startsLater)
            .length,
          // Students the automatic monthly posting could not price (grouped by reason), or null.
          feePlan: lastPlanRun(req.user.tenantId),
          classes: CLASS_KEYS.filter((k) => byClass.has(k)).map((k) =>
            byClass.get(k),
          ),
          pending: { unlinkedPayers: unlinked },
          // Safeguard (owner 2026-12-28): the Accountant finalises payroll alone, so the Admin sees who and when.
          payroll: latestPayroll,
          // Safeguard (owner 2026-12-28): receipts cancelled today, so the Admin sees them the same evening.
          cancelledToday,
          // The store returns groups (kind x mode); a total of only what still counts is summed here.
          today: {
            paise: todayReceipts.groups.reduce((n, g) => n + g.paise, 0),
            count: todayReceipts.groups.reduce((n, g) => n + g.count, 0),
          },
        });
      } catch (err) {
        next(err);
      }
    },
  );
  // Light, fast numbers for the live "Fee Collection" card (polled every few seconds).
  router.get(
    "/dashboard/collection",
    authenticate,
    requirePermission("dashboard.collection"),
    async (req, res, next) => {
      try {
        const today = todayIst();
        const out = await deps.receiptStore.list({
          tenantId: req.user.tenantId,
          from: today,
          to: today,
          page: 1,
          pageSize: 1,
        });
        res.json({ date: today, ...collectionFromGroups(out.groups) });
      } catch (err) {
        next(err);
      }
    },
  );
  // School and Bus fee totals for the "Fees" card. The Cashier sees the same card as the Admin
  // (design request, 2026-11-08), but NOT the funds: this route returns no balances at all.
  router.get(
    "/dashboard/fee-totals",
    authenticate,
    requirePermission("dashboard.collection"),
    async (req, res, next) => {
      try {
        const fy = getFinancialYear(new Date());
        const rows = await buildFeeRows({
          deps,
          tenantId: req.user.tenantId,
          fy,
          filters: { status: "active" },
          asOf: todayIst(),
        });
        res.json({
          fy,
          feesByKind: totalsByKind(rows),
          noPlanStudents: rows.filter((r) => !r.planPosted && !r.startsLater)
            .length,
        });
      } catch (err) {
        next(err);
      }
    },
  );
  // Class strength: how many students are in each class (active, inactive or all).
  router.get(
    "/dashboard/class-strength",
    authenticate,
    requirePermission("dashboard.collection"),
    async (req, res, next) => {
      try {
        const { status } = strengthQuery.parse(req.query);
        const students = await deps.studentStore.forFees(
          req.user.tenantId,
          status === "all" ? {} : { status },
        );
        const by = new Map();
        for (const s of students)
          by.set(s.classKey, (by.get(s.classKey) ?? 0) + 1);
        const rows = CLASS_KEYS.filter((k) => by.has(k)).map((k) => ({
          classKey: k,
          students: by.get(k),
        }));
        res.json({
          status,
          rows,
          totalStudents: rows.reduce((n, r) => n + r.students, 0),
        });
      } catch (err) {
        next(err);
      }
    },
  );
  // School fees and Bus fees by class + section, up to the end of the chosen month.
  router.get(
    "/dashboard/fee-summary",
    authenticate,
    requirePermission("dashboard.fee-summary"),
    async (req, res, next) => {
      try {
        const q = summaryQuery.parse(req.query);
        const tenantId = req.user.tenantId;
        const fy = getFinancialYear(new Date());
        const months = sessionMonths(fy);
        const now = todayIst().slice(0, 7);
        const month =
          q.month ??
          (now < months[0] ? months[0] : now > months[9] ? months[9] : now);
        if (!months.includes(month))
          return res.status(400).json({
            error: {
              code: "BAD_MONTH",
              message: `Choose a month from ${months[0]} to ${months[9]}.`,
              requestId: req.id,
            },
          });
        const rows = await buildFeeRows({
          deps,
          tenantId,
          fy,
          filters: q.status === "all" ? {} : { status: q.status },
          asOf: lastDayOf(month),
        });
        res.json({
          fy,
          month,
          months,
          status: q.status,
          school: summarizeByClass(rows, "school"),
          bus: summarizeByClass(rows, "bus"),
        });
      } catch (err) {
        next(err);
      }
    },
  );
  return router;
}
