import { randomUUID } from "node:crypto";
import { ExpenseVoucher } from "../models/ExpenseVoucher.js";
import { ReceiptCancellation } from "../models/ReceiptCancellation.js";
import { SessionYear } from "../models/SessionYear.js";

/** Data access for school sessions (financial years). */
export function makeSessionStore() {
  return {
    /** The session record for a year; created OPEN the first time it is needed. */
    async ensure(tenantId, fy) {
      await SessionYear.updateOne(
        { tenantId, fy },
        { $setOnInsert: { status: "open" } },
        { upsert: true },
      );
      return SessionYear.findOne({ tenantId, fy }).lean();
    },
    list: (tenantId) => SessionYear.find({ tenantId }).sort({ fy: -1 }).lean(),
    async openFys(tenantId) {
      const rows = await SessionYear.find({ tenantId, status: "open" })
        .select("fy")
        .lean();
      return rows.map((r) => r.fy);
    },
    /** True when the year takes no more financial writes: closed, or its close has begun. */
    async isClosed(tenantId, fy) {
      return !!(await SessionYear.exists({
        tenantId,
        fy,
        $or: [{ status: "closed" }, { "closing.closeId": { $exists: true } }],
      }));
    },
    /** Counts that must be zero before a year can be closed. */
    async pendingCounts(tenantId) {
      const [pendingCancellations, pendingVouchers] = await Promise.all([
        ReceiptCancellation.countDocuments({ tenantId, status: "requested" }),
        ExpenseVoucher.countDocuments({ tenantId, status: "pending" }),
      ]);
      return { pendingCancellations, pendingVouchers };
    },
    /**
     * Starts (or resumes) the close operation. One closeId per operation; a retry after a failure
     * reuses it. Returns { state: 'started', closeId, resumed } | { state: 'busy' } | { state: 'closed' }.
     * 'busy' = another request is closing it right now (a close that stopped for 10 minutes counts as stopped).
     */
    async beginClose({ tenantId, fy, user }) {
      const now = new Date();
      const stale = new Date(now.getTime() - 10 * 60_000);
      const cur = await SessionYear.findOne({ tenantId, fy }).lean();
      if (!cur) return { state: "busy" };
      if (cur.status === "closed") return { state: "closed" };
      const closeId = cur.closing?.closeId ?? randomUUID();
      const won = await SessionYear.findOneAndUpdate(
        {
          tenantId,
          fy,
          status: "open",
          $or: [
            { "closing.closeId": { $exists: false } },
            { "closing.stage": "failed" },
            { "closing.updatedAt": { $lt: stale } },
          ],
        },
        {
          $set: {
            closing: {
              closeId,
              stage: "started",
              startedAt: cur.closing?.startedAt ?? now,
              updatedAt: now,
              startedBy: cur.closing?.startedBy ?? user.id,
              startedByName: cur.closing?.startedByName ?? user.name,
            },
          },
        },
        { returnDocument: "after" },
      ).lean();
      return won
        ? { state: "started", closeId, resumed: !!cur.closing?.closeId }
        : { state: "busy" };
    },
    /** Progress marker of the running close (only the owner of closeId can move it). */
    setStage({ tenantId, fy, closeId, stage, carried, error }) {
      return SessionYear.updateOne(
        { tenantId, fy, status: "open", "closing.closeId": closeId },
        {
          $set: {
            "closing.stage": stage,
            "closing.updatedAt": new Date(),
            ...(carried !== undefined ? { "closing.carried": carried } : {}),
            ...(error !== undefined
              ? { "closing.error": String(error).slice(0, 300) }
              : {}),
          },
        },
      );
    },
    /** Closes an OPEN session once. Returns null when it was already closed (a double click). */
    markClosed({ tenantId, fy, user, summary, closeId }) {
      return SessionYear.findOneAndUpdate(
        { tenantId, fy, status: "open", "closing.closeId": closeId },
        {
          $set: {
            status: "closed",
            closedAt: new Date(),
            closedBy: user.id,
            closedByName: user.name,
            summary,
          },
        },
        { returnDocument: "after" },
      ).lean();
    },
  };
}
