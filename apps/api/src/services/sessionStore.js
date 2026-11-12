import { ExpenseVoucher } from '../models/ExpenseVoucher.js';
import { ReceiptCancellation } from '../models/ReceiptCancellation.js';
import { SessionYear } from '../models/SessionYear.js';

/** Data access for school sessions (financial years). */
export function makeSessionStore() {
  return {
    /** The session record for a year; created OPEN the first time it is needed. */
    async ensure(tenantId, fy) {
      await SessionYear.updateOne(
        { tenantId, fy },
        { $setOnInsert: { status: 'open' } },
        { upsert: true },
      );
      return SessionYear.findOne({ tenantId, fy }).lean();
    },
    list: (tenantId) => SessionYear.find({ tenantId }).sort({ fy: -1 }).lean(),
    async openFys(tenantId) {
      const rows = await SessionYear.find({ tenantId, status: 'open' }).select('fy').lean();
      return rows.map((r) => r.fy);
    },
    async isClosed(tenantId, fy) {
      return !!(await SessionYear.exists({ tenantId, fy, status: 'closed' }));
    },
    /** Counts that must be zero before a year can be closed. */
    async pendingCounts(tenantId) {
      const [pendingCancellations, pendingVouchers] = await Promise.all([
        ReceiptCancellation.countDocuments({ tenantId, status: 'requested' }),
        ExpenseVoucher.countDocuments({ tenantId, status: 'pending' }),
      ]);
      return { pendingCancellations, pendingVouchers };
    },
    /** Closes an OPEN session once. Returns null when it was already closed (a double click). */
    markClosed({ tenantId, fy, user, summary }) {
      return SessionYear.findOneAndUpdate(
        { tenantId, fy, status: 'open' },
        {
          $set: {
            status: 'closed',
            closedAt: new Date(),
            closedBy: user.id,
            closedByName: user.name,
            summary,
          },
        },
        { new: true },
      ).lean();
    },
  };
}
