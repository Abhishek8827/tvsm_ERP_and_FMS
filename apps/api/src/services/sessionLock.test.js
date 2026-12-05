import mongoose from "mongoose";
import { beforeEach, describe, expect, it } from "vitest";
import {
  assertFyOpen,
  fyOfDateString,
  resetSessionLockCache,
  sessionGuard,
  sessionLockPlugin,
  setSessionLookup,
} from "./sessionLock.js";

/** The year states the fake database knows. */
let states;
let lookups;
beforeEach(() => {
  states = { "2026-27": "closed", "2027-28": null, "2025-26": "closing" };
  lookups = 0;
  setSessionLookup(async (_t, fy) => {
    lookups += 1;
    return states[fy] ?? null;
  });
  resetSessionLockCache();
});

describe("assertFyOpen", () => {
  it("refuses a closed year with SESSION_CLOSED (409)", async () => {
    await expect(assertFyOpen("t", "2026-27")).rejects.toMatchObject({
      code: "SESSION_CLOSED",
      status: 409,
    });
  });
  it("lets an open year through", async () => {
    await expect(assertFyOpen("t", "2027-28")).resolves.toBeUndefined();
  });
  it("a year whose close has begun is frozen too (the carried amounts must not go stale)", async () => {
    await expect(assertFyOpen("t", "2025-26")).rejects.toMatchObject({
      code: "SESSION_CLOSED",
    });
  });
  it("ignores empty or malformed years and checks each year once", async () => {
    await assertFyOpen("t", [undefined, "bad", "2027-28"]);
    expect(lookups).toBe(1);
  });
  it("a closed year is remembered (it never reopens); an open year is asked again", async () => {
    await assertFyOpen("t", "2027-28");
    await assertFyOpen("t", "2027-28");
    expect(lookups).toBe(2);
    await expect(assertFyOpen("t", "2026-27")).rejects.toBeTruthy();
    await expect(assertFyOpen("t", "2026-27")).rejects.toBeTruthy();
    expect(lookups).toBe(3);
  });
});

describe("fyOfDateString", () => {
  it("uses the April to March year", () => {
    expect(fyOfDateString("2027-03-31")).toBe("2026-27");
    expect(fyOfDateString("2027-04-01")).toBe("2027-28");
    expect(fyOfDateString("nope")).toBeUndefined();
  });
});

describe("sessionGuard (the API layer)", () => {
  const closed = new Set(["2026-27"]);
  const guard = (now = "2027-03-31T10:00:00+05:30") =>
    sessionGuard({
      isClosed: async (_t, fy) => closed.has(fy),
      now: () => new Date(now),
    });
  const run = async (mw, req) => {
    let out;
    await mw(
      { user: { tenantId: "t" }, query: {}, body: {}, ...req },
      {},
      (e) => (out = e ?? "next"),
    );
    return out;
  };
  it("refuses a write on today's year when that year is closed", async () => {
    const e = await run(guard(), {
      method: "POST",
      originalUrl: "/api/receipts",
    });
    expect(e).toMatchObject({ code: "SESSION_CLOSED", status: 409 });
  });
  it("lets the same write through once today is in the next year", async () => {
    expect(await run(guard('2027-04-02T10:00:00+05:30'), { method: 'POST', originalUrl: '/api/receipts' })).toBe('next'); // prettier-ignore
  });
  it("reads are never blocked", async () => {
    expect(
      await run(guard(), { method: "GET", originalUrl: "/api/receipts/123" }),
    ).toBe("next");
  });
  it("setup and non-financial areas are not frozen", async () => {
    for (const url of [
      "/api/students",
      "/api/users",
      "/api/certificates/x",
      "/api/banks",
      "/api/expense-heads",
    ])
      expect(
        await run(guard(), { method: "POST", originalUrl: url }),
        url,
      ).toBe("next");
  });
  it("the year named in the URL, body or query decides (a future year stays open)", async () => {
    const mw = guard("2027-04-02T10:00:00+05:30"); // today is the NEXT year
    expect(await run(mw, { method: 'PUT', originalUrl: '/api/fee-structure/2026-27' })).toMatchObject({ code: 'SESSION_CLOSED' }); // prettier-ignore
    expect(
      await run(mw, {
        method: "PUT",
        originalUrl: "/api/fee-structure/2028-29",
      }),
    ).toBe("next");
    expect(await run(mw, { method: 'POST', originalUrl: '/api/rebates', body: { fy: '2026-27' } })).toMatchObject({ code: 'SESSION_CLOSED' }); // prettier-ignore
    expect(await run(mw, { method: 'POST', originalUrl: '/api/fee-plan/apply?fy=2026-27', query: { fy: '2026-27' } })).toMatchObject({ code: 'SESSION_CLOSED' }); // prettier-ignore
  });
  it("does nothing for a request that is not signed in (sign-in answers that)", async () => {
    expect(await run(guard(), { method: 'POST', originalUrl: '/api/receipts', user: undefined })).toBe('next'); // prettier-ignore
  });
});

// ---- the database layer: the hooks the plugin puts on a model -------------------------------
function makeSchema(extra = {}) {
  const schema = new mongoose.Schema({ fy: String });
  schema.plugin(sessionLockPlugin, {
    fyOf: (o) => (typeof o.fy === "string" ? o.fy : undefined),
    fields: ["tenantId", "fy"],
    labelOnly: ["headName"],
    ...extra,
  });
  return schema;
}
const hook = (schema, op) => schema.s.hooks._pres.get(op).map((h) => h.fn);
/** A query as the hook sees it: filter, update, and the stored rows a lookup would find. */
const query = (op, filter, update, rows = []) => ({
  op,
  getFilter: () => filter,
  getOptions: () => ({}),
  getUpdate: () => update,
  model: {
    find: () => ({
      select: () => ({ setOptions: () => ({ lean: async () => rows }) }),
    }),
  },
});
const runPre = async (schema, op, ctx, ...args) => {
  for (const fn of hook(schema, op)) await fn.call(ctx, ...args);
};

describe("model hook (what the database layer refuses, whichever route wrote it)", () => {
  const schema = makeSchema();
  const U = (filter, update, rows) => runPre(schema, 'updateOne', query('updateOne', filter, update, rows)); // prettier-ignore

  it("update of a record of a closed year, found by the year in the filter", async () => {
    await expect(U({ tenantId: 't', fy: '2026-27' }, { $set: { totalPaise: 1 } })).rejects.toMatchObject({ code: 'SESSION_CLOSED' }); // prettier-ignore
  });
  it("update found only by _id: the stored record says its year is closed", async () => {
    await expect(U({ tenantId: 't', _id: 'x' }, { $set: { totalPaise: 1 } }, [{ tenantId: 't', fy: '2026-27' }])).rejects.toMatchObject({ code: 'SESSION_CLOSED' }); // prettier-ignore
  });
  it("same update on an open year is allowed", async () => {
    await expect(U({ tenantId: 't', _id: 'x' }, { $set: { totalPaise: 1 } }, [{ tenantId: 't', fy: '2027-28' }])).resolves.toBeUndefined(); // prettier-ignore
  });
  it("an upsert that would CREATE a record in a closed year is refused", async () => {
    await expect(U({ tenantId: 't', fy: '2026-27', head: 'x' }, { $setOnInsert: { amountPaise: 5 } })).rejects.toBeTruthy(); // prettier-ignore
  });
  it("moving a record INTO a closed year is refused", async () => {
    await expect(U({ tenantId: 't', _id: 'x' }, { $set: { fy: '2026-27' } }, [{ tenantId: 't', fy: '2027-28' }])).rejects.toBeTruthy(); // prettier-ignore
  });
  it("a head rename may refresh display labels on closed records (no money in a label)", async () => {
    await expect(runPre(schema, 'updateMany', query('updateMany', { tenantId: 't', headId: 'h' }, { $set: { headName: 'New' } }, [{ tenantId: 't', fy: '2026-27' }]))).resolves.toBeUndefined(); // prettier-ignore
  });
  it("...but a label change that also touches an amount is refused", async () => {
    await expect(runPre(schema, 'updateMany', query('updateMany', { tenantId: 't', headId: 'h' }, { $set: { headName: 'New', amountPaise: 9 } }, [{ tenantId: 't', fy: '2026-27' }]))).rejects.toBeTruthy(); // prettier-ignore
  });
  it("an update pipeline or an unknown operator gets no label exception", async () => {
    await expect(runPre(schema, 'updateMany', query('updateMany', { tenantId: 't', _id: 'x' }, [{ $set: { headName: 'N' } }], [{ tenantId: 't', fy: '2026-27' }]))).rejects.toBeTruthy(); // prettier-ignore
  });
  it("deletes are refused on a closed year, allowed on an open one", async () => {
    const D = (rows) => runPre(schema, 'deleteMany', query('deleteMany', { tenantId: 't', _id: { $in: ['a'] } }, undefined, rows)); // prettier-ignore
    await expect(D([{ tenantId: "t", fy: "2026-27" }])).rejects.toBeTruthy();
    await expect(
      D([{ tenantId: "t", fy: "2027-28" }]),
    ).resolves.toBeUndefined();
  });
  it("a mixed batch is refused if ANY row is in a closed year", async () => {
    await expect(U({ tenantId: 't', _id: { $in: ['a', 'b'] } }, { $set: { x: 1 } }, [{ tenantId: 't', fy: '2027-28' }, { tenantId: 't', fy: '2026-27' }])).rejects.toBeTruthy(); // prettier-ignore
  });
  it("a frozen year (close begun) refuses too", async () => {
    await expect(
      U({ tenantId: "t", fy: "2025-26" }, { $set: { x: 1 } }),
    ).rejects.toBeTruthy();
  });

  it("inserting a new record into a closed year (save)", async () => {
    const doc = (fy) => ({ tenantId: 't', fy, toObject() { return { tenantId: 't', fy }; }, $session: () => undefined }); // prettier-ignore
    await expect(runPre(schema, 'save', doc('2026-27'))).rejects.toMatchObject({ code: 'SESSION_CLOSED' }); // prettier-ignore
    await expect(
      runPre(schema, "save", doc("2027-28")),
    ).resolves.toBeUndefined();
  });
  it("insertMany: one closed-year record stops the whole batch", async () => {
    await expect(runPre(schema, 'insertMany', {}, [{ tenantId: 't', fy: '2027-28' }, { tenantId: 't', fy: '2026-27' }])).rejects.toBeTruthy(); // prettier-ignore
    await expect(runPre(schema, 'insertMany', {}, [{ tenantId: 't', fy: '2027-28' }])).resolves.toBeUndefined(); // prettier-ignore
  });
  it("bulkWrite: inserts, upserts and updates are all checked", async () => {
    const ctx = { find: () => ({ select: () => ({ setOptions: () => ({ lean: async () => [] }) }) }) }; // prettier-ignore
    const op = (o) => runPre(schema, "bulkWrite", ctx, [o]);
    await expect(op({ insertOne: { document: { tenantId: 't', fy: '2026-27' } } })).rejects.toBeTruthy(); // prettier-ignore
    await expect(op({ updateOne: { filter: { tenantId: 't', fy: '2026-27', head: 'a' }, update: { $setOnInsert: { amountPaise: 1 } }, upsert: true } })).rejects.toBeTruthy(); // prettier-ignore
    await expect(op({ updateOne: { filter: { tenantId: 't', fy: '2027-28', head: 'a' }, update: { $setOnInsert: { amountPaise: 1 } }, upsert: true } })).resolves.toBeUndefined(); // prettier-ignore
  });
});

describe("records without a year of their own take the year of the record they point at", () => {
  it("a cancellation request for a receipt of a closed year is refused", async () => {
    const schema = makeSchema({ fyOf: async (o) => (o.receiptId === 'r-old' ? '2026-27' : o.receiptId === 'r-new' ? '2027-28' : undefined), fields: ['tenantId', 'receiptId'] }); // prettier-ignore
    const doc = (receiptId) => ({ tenantId: 't', toObject() { return { tenantId: 't', receiptId }; }, $session: () => undefined }); // prettier-ignore
    await expect(runPre(schema, 'save', doc('r-old'))).rejects.toMatchObject({ code: 'SESSION_CLOSED' }); // prettier-ignore
    await expect(runPre(schema, "save", doc("r-new"))).resolves.toBeUndefined();
  });
});

describe("bulkWrite on many rows found by _id", () => {
  it("looks the stored years up ONCE, not once per row, and refuses if any row is closed", async () => {
    const schema = makeSchema();
    let finds = 0;
    const ctx = {
      find: () => {
        finds += 1;
        return { select: () => ({ lean: async () => [{ tenantId: 't', fy: '2027-28' }, { tenantId: 't', fy: '2026-27' }] }) }; // prettier-ignore
      },
    };
    const ops = Array.from({ length: 200 }, () => ({
      updateOne: { filter: { tenantId: 't', _id: new mongoose.Types.ObjectId() }, update: { $set: { dueDate: 'x' } } }, // prettier-ignore
    }));
    await expect(runPre(schema, 'bulkWrite', ctx, ops)).rejects.toMatchObject({ code: 'SESSION_CLOSED' }); // prettier-ignore
    expect(finds).toBe(1);
  });
});
