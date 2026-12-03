import mongoose from "mongoose";
import { getFinancialYear, istStartOfDay } from "@erp/shared";
import { SessionYear } from "../models/SessionYear.js";
import { AppError } from "../utils/errors.js";

/**
 * Closed-session lock. A closed session (financial year) is read-only forever: no new receipts,
 * no cancellations, no vouchers, no financial edits. Viewing, printing and reports stay open.
 *
 * Two layers, so a forgotten check in one route can never open a closed year:
 *   1. sessionGuard(): an API middleware that refuses financial writes early (409 SESSION_CLOSED).
 *   2. sessionLockPlugin(): a database-model hook on every financial collection. Whatever code
 *      writes (insert, update, delete, bulk), the hook looks at the year of the record and refuses.
 *
 * A closed year never reopens, so "closed" answers are cached for the life of the process; an
 * "open" answer is always asked again from the database.
 */
const closedCache = new Map(); // tenantId -> Set of closed years
const FY_RE = /^\d{4}-\d{2}$/;

export const sessionClosedError = (fy) =>
  new AppError(
    "SESSION_CLOSED",
    409,
    `Session ${fy} is closed and read-only. Records of a closed session cannot be added or changed.`,
  );

/** Test helper: forget what was cached. */
export function resetSessionLockCache() {
  closedCache.clear();
}

/**
 * The year-lookup: 'closed', 'closing' or null. A year is frozen as soon as its close begins (so
 * the amounts carried forward cannot go stale) and stays frozen until the close finishes.
 * Replaceable in tests; in the app it reads the SessionYear collection.
 */
let lookup = async (tenantId, fy, session) => {
  const row = await SessionYear.findOne({ tenantId, fy })
    .select("status closing.closeId")
    .session(session ?? null)
    .lean();
  if (row?.status === "closed") return "closed";
  return row?.closing?.closeId ? "closing" : null;
};
export function setSessionLookup(fn) {
  lookup = fn;
  closedCache.clear();
}

/** True when the year takes no more financial writes (closed, or its close is under way). */
export async function isFyClosed(tenantId, fy, session) {
  if (!fy || !FY_RE.test(fy)) return false;
  if (closedCache.get(tenantId)?.has(fy)) return true;
  const state = await lookup(tenantId, fy, session);
  if (state === "closed") {
    if (!closedCache.has(tenantId)) closedCache.set(tenantId, new Set());
    closedCache.get(tenantId).add(fy);
  }
  return !!state;
}

/** Throws SESSION_CLOSED (409) when any of the given years is closed. */
export async function assertFyOpen(tenantId, fys, session) {
  for (const fy of new Set([fys].flat().filter(Boolean)))
    if (await isFyClosed(tenantId, fy, session)) throw sessionClosedError(fy);
}

/** "2027-03-31" -> "2026-27". Same IST rule as everywhere else. */
export const fyOfDateString = (d) =>
  typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d)
    ? getFinancialYear(istStartOfDay(d))
    : undefined;

// Records that have no year of their own take the year of the record they point at.
const isId = (v) =>
  typeof v === "string" || v instanceof mongoose.Types.ObjectId;
async function fyOfRef(modelName, tenantId, id) {
  if (!tenantId || !isId(id)) return undefined;
  const row = await mongoose
    .model(modelName)
    .findOne({ tenantId, _id: id })
    .select("fy")
    .lean();
  return row?.fy;
}
/** A receipt cancellation belongs to the year of its receipt. */
export const fyOfReceipt = (tenantId, receiptId) =>
  fyOfRef("Receipt", tenantId, receiptId);
/** A voucher / payment reversal belongs to the year of the payment (or voucher) it undoes. */
export const fyOfReversal = (o) =>
  o.kind === "payment"
    ? fyOfRef("ExpensePayment", o.tenantId, o.targetId)
    : fyOfRef("ExpenseVoucher", o.tenantId, o.voucherId);

// ------------------------------------------------------------------------------------------
// Layer 2: the model hook
// ------------------------------------------------------------------------------------------
const WRITE_QUERY_OPS = [
  "updateOne",
  "updateMany",
  "findOneAndUpdate",
  "findOneAndReplace",
  "replaceOne",
  "deleteOne",
  "deleteMany",
  "findOneAndDelete",
];
const UPDATE_OPERATORS = [
  "$set",
  "$setOnInsert",
  "$unset",
  "$push",
  "$pull",
  "$inc",
  "$addToSet",
];

/** Every field the update would touch. */
function touchedFields(update) {
  if (!update || typeof update !== "object" || Array.isArray(update))
    return null; // pipeline
  const keys = [];
  for (const [k, v] of Object.entries(update)) {
    if (k.startsWith("$")) {
      if (!UPDATE_OPERATORS.includes(k)) return null; // an operator we do not understand: no exception
      keys.push(...Object.keys(v ?? {}).map((f) => f.split(".")[0]));
    } else keys.push(k.split(".")[0]);
  }
  return keys;
}

/**
 * @param schema   the model schema
 * @param opts.fyOf      (plain object) => year string | undefined | Promise of it. Works on a
 *                       document, a filter or an update's $set / $setOnInsert values.
 * @param opts.fields    fields to read when the year must be looked up from stored rows
 * @param opts.labelOnly names of fields a closed record may still get: display labels that are
 *                       copied from a renamed head (headName, categoryName). They carry no money.
 */
export function sessionLockPlugin(schema, { fyOf, fields, labelOnly = [] }) {
  const select = fields.join(" ");

  const yearsOf = async (objs) => {
    const out = new Set();
    for (const o of objs) {
      const fy = await fyOf(o);
      if (fy) out.add(fy);
    }
    return [...out];
  };

  async function checkQuery(query) {
    const opts = query.getOptions?.() ?? {};
    const session = opts.session;
    const tenantId = query.getFilter().tenantId;
    if (!tenantId) return; // the tenant plugin rejects this query anyway

    // A rename of a head that only refreshes display labels is allowed on closed records.
    const update = query.getUpdate?.();
    if (labelOnly.length && update) {
      const touched = touchedFields(update);
      if (
        touched &&
        touched.length &&
        touched.every((f) => labelOnly.includes(f))
      )
        return;
    }

    const filter = query.getFilter();
    const fys = new Set();
    // The year named by the filter / the new values (also covers an upsert that creates a record).
    for (const o of [
      filter,
      update?.$set,
      update?.$setOnInsert,
      update?.$push,
      query._update,
    ])
      if (o && typeof o === "object") {
        const fy = await fyOf(o);
        if (fy) fys.add(fy);
      }
    // The year of the records that would really be touched.
    if (!(await fyOf(filter))) {
      const rows = await query.model
        .find(filter)
        .select(select)
        .setOptions({ session })
        .lean();
      for (const fy of await yearsOf(rows)) fys.add(fy);
    }
    await assertFyOpen(tenantId, [...fys], session);
  }

  async function checkDocs(docs, session) {
    for (const d of docs) {
      const obj = typeof d?.toObject === "function" ? d.toObject() : d;
      const fy = await fyOf(obj);
      if (fy) await assertFyOpen(obj.tenantId ?? d.tenantId, fy, session);
    }
  }

  for (const op of WRITE_QUERY_OPS)
    schema.pre(op, async function () {
      await checkQuery(this);
    });

  schema.pre("save", async function () {
    await checkDocs([this], this.$session?.());
  });
  schema.pre("insertMany", async function (docs) {
    await checkDocs([docs].flat(), undefined);
  });
  schema.pre("bulkWrite", async function (ops) {
    const model = this;
    const batchIds = []; // _id-only filters, looked up together (one query, not one per row)
    let tenantId;
    for (const o of ops ?? []) {
      if (o.insertOne) await checkDocs([o.insertOne.document], undefined);
      for (const kind of [
        "updateOne",
        "updateMany",
        "replaceOne",
        "deleteOne",
        "deleteMany",
      ]) {
        const x = o[kind];
        if (!x) continue;
        const f = x.filter ?? {};
        tenantId ??= f.tenantId;
        const onlyId = isId(f._id) && !(await fyOf(f));
        if (onlyId && !x.upsert) {
          batchIds.push(f._id);
          // the new values may still name a year (a move into a closed year)
          for (const v of [
            x.update?.$set,
            x.update?.$setOnInsert,
            x.replacement,
          ]) {
            const fy = v && (await fyOf(v));
            if (fy) await assertFyOpen(tenantId, fy);
          }
          continue;
        }
        await checkQuery({
          op: kind,
          model,
          getFilter: () => f,
          getOptions: () => ({}),
          getUpdate: () => x.update ?? x.replacement,
          _update: x.replacement,
        });
      }
    }
    if (batchIds.length && tenantId) {
      const rows = await model
        .find({ tenantId, _id: { $in: batchIds } })
        .select(select)
        .lean();
      await assertFyOpen(tenantId, await yearsOf(rows));
    }
  });
}

// ------------------------------------------------------------------------------------------
// Layer 1: the API middleware
// ------------------------------------------------------------------------------------------
const WRITE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/**
 * Financial write routes. Setup areas that are not tied to a year (banks, expense heads, users,
 * students, certificates, settings) are NOT listed: closing a year must not freeze them.
 */
export const GUARDED_PREFIXES = [
  "/api/receipts",
  "/api/transport",
  "/api/receipt-cancellations",
  "/api/vouchers",
  "/api/expense-payments",
  "/api/expense-reversals",
  "/api/petty",
  "/api/transfers",
  "/api/rebates",
  "/api/old-dues",
  "/api/fee-plan",
  "/api/fee-structure",
  "/api/fees-database",
];

/**
 * Refuses financial writes to a closed year before any work starts. The year is the one named in
 * the URL ("/fee-structure/2026-27") or the body / query ("fy"), else today's year (IST).
 * `isClosed(tenantId, fy)` is injected (sessionStore.isClosed).
 */
export function sessionGuard({ isClosed, now = () => new Date() }) {
  return async (req, _res, next) => {
    try {
      if (!WRITE_METHODS.has(req.method)) return next();
      const path = req.originalUrl.split("?")[0];
      if (!GUARDED_PREFIXES.some((p) => path === p || path.startsWith(`${p}/`)))
        return next();
      const tenantId = req.user?.tenantId ?? req.tenantId;
      if (!tenantId) return next(); // not signed in yet: authenticate answers that
      const named = [
        /\/(\d{4}-\d{2})(?:\/|$)/.exec(path)?.[1],
        typeof req.body?.fy === "string" ? req.body.fy : undefined,
        typeof req.query?.fy === "string" ? req.query.fy : undefined,
      ].filter((x) => x && FY_RE.test(x));
      const fys = named.length ? named : [getFinancialYear(now())];
      for (const fy of new Set(fys))
        if (await isClosed(tenantId, fy)) throw sessionClosedError(fy);
      next();
    } catch (err) {
      next(err);
    }
  };
}
