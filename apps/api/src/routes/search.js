import { Router } from "express";
import { z } from "zod";
import { requireRole } from "../middleware/requireRole.js";

const query = z.object({ q: z.string().trim().min(2).max(60) });

/**
 * GET /api/search?q=  - the top-bar search. Returns the few best matching students (by name,
 * father's name, scholar number, mobile...) and receipts (number, or the student's name/scholar number)
 * so a person can jump straight to one. Same read access as the Students and Receipts lists; only
 * small, non-sensitive fields come back (no mobile, address or fee amounts of a student).
 */
export function searchRouter(deps, authenticate) {
  const router = Router();
  router.get(
    "/search",
    authenticate,
    requireRole("admin", "principal", "cashier"),
    async (req, res, next) => {
      try {
        const { q } = query.parse(req.query);
        const tenantId = req.user.tenantId;
        const [students, receipts] = await Promise.all([
          deps.studentStore.list({
            tenantId,
            q,
            status: "active",
            page: 1,
            pageSize: 6,
            sort: "name",
            dir: "asc",
          }),
          deps.receiptStore.list({ tenantId, q, page: 1, pageSize: 5 }),
        ]);
        res.json({
          students: students.rows.map((s) => ({
            id: String(s._id),
            name: s.name,
            admissionNo: s.admissionNo,
            classKey: s.classKey,
            section: s.section ?? "",
          })),
          receipts: receipts.rows.map((r) => ({
            id: String(r._id),
            number: r.number,
            studentName: r.student?.name ?? "",
            totalPaise: r.totalPaise,
            status: r.status,
          })),
        });
      } catch (err) {
        next(err);
      }
    },
  );
  return router;
}
