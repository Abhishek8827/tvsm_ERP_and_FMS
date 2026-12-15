import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { loadEnv } from "../config/env.js";
import { createLogger } from "../utils/logger.js";

const TENANT = "tvsm";
const env = loadEnv({
  MONGODB_URI: "mongodb://unused",
  NODE_ENV: "test",
  DEFAULT_TENANT_ID: TENANT,
});
const users = Object.fromEntries(
  ["admin", "principal", "cashier"].map((r) => [
    r,
    {
      _id: r,
      firebaseUid: r,
      email: `${r}@x.com`,
      name: r,
      role: r,
      tenantId: TENANT,
      isActive: true,
    },
  ]),
);
const as = (t) => ({ Authorization: `Bearer ${t}` });

/** Two students, June and July posted at Rs 1000; the chart now says Rs 1200 for class 5. */
function build({ tuition = 120_000 } = {}) {
  const audit = [];
  const revisions = [];
  const chart = {
    fy: "2026-27",
    classFees: [
      { classKey: "5", monthlyTuitionPaise: tuition, admissionPaise: 0 },
    ],
    formFeePaise: 0,
    villages: [],
    dueDay: 10,
    graceDays: 10,
  };
  const students = ["s1", "s2"].map((id) => ({
    _id: id,
    name: `N${id}`,
    admissionNo: id,
    classKey: "5",
  }));
  const base = students.flatMap((s) =>
    ["2026-06", "2026-07"].map((p) => ({
      _id: `${s._id}-${p}`,
      studentId: s._id,
      head: "tuition",
      period: p,
      dueDate: `${p}-10`,
      amountPaise: 100_000,
    })),
  );
  const deps = {
    sessionStore: { isClosed: async () => false },
    verifyToken: async (t) => ({ uid: t, role: t, tenantId: TENANT }),
    userStore: {
      findByFirebaseUid: async (_t, uid) => users[uid],
      touchLogin: async () => {},
    },
    auditStore: { append: async (e) => audit.push(e) },
    feeStore: { get: async (_t, fy) => (fy === "2030-31" ? null : chart) },
    studentStore: { activeForPlan: async () => students },
    chargeStore: {
      // applied revisions change what the engine sees, like the real store
      feeChargesForYear: async () =>
        base.map((c) => {
          const d = revisions
            .filter((r) => r.chargeId === c._id)
            .reduce((n, r) => n + r.deltaPaise, 0);
          return d
            ? { ...c, amountPaise: c.amountPaise + d, revisionPaise: d }
            : c;
        }),
      saveRevisions: async (_t, docs) => {
        const fresh = docs.filter(
          (d) =>
            !revisions.some(
              (r) => r.chargeId === d.chargeId && r.batchId === d.batchId,
            ),
        );
        revisions.push(...fresh);
        return fresh.length;
      },
    },
    receiptStore: { linesForStudents: async () => [] },
    rebateStore: { activeForStudents: async () => [] },
  };
  return {
    app: createApp(env, createLogger("silent"), deps),
    audit,
    revisions,
  };
}

const preview = (app, as_ = "admin") =>
  request(app)
    .post("/api/fee-structure/2026-27/revision/preview")
    .set(as(as_))
    .send({ fromPeriod: "2026-06" });

describe("mid-year fee change API", () => {
  it("preview shows the totals and changes nothing", async () => {
    const { app, revisions } = build();
    const res = await preview(app);
    expect(res.status).toBe(200);
    expect(res.body.summary).toEqual({
      students: 2,
      months: 4,
      upPaise: 80_000,
      downPaise: 0,
    });
    expect(res.body.rows[0]).toMatchObject({
      previousPaise: 100_000,
      newPaise: 120_000,
      deltaPaise: 20_000,
    });
    expect(revisions).toHaveLength(0);
  });

  it("preview when the chart matches the posted fees: nothing to change", async () => {
    const { app } = build({ tuition: 100_000 });
    const res = await preview(app);
    expect(res.body.summary).toEqual({
      students: 0,
      months: 0,
      upPaise: 0,
      downPaise: 0,
    });
  });

  it("apply needs the Admin's reason and exactly the preview that was seen", async () => {
    const { app, revisions } = build();
    const p = (await preview(app)).body.summary;
    const send = (body) =>
      request(app)
        .post("/api/fee-structure/2026-27/revision/apply")
        .set(as("admin"))
        .send(body);
    expect(
      (await send({ fromPeriod: "2026-06", expect: p, batchId: "batch-0001" }))
        .status,
    ).toBe(400); // no reason
    expect(
      (
        await send({
          fromPeriod: "2026-06",
          reason: "xx",
          expect: p,
          batchId: "batch-0001",
        })
      ).status,
    ).toBe(400);
    const stale = await send({
      fromPeriod: "2026-06",
      reason: "Fee raised from July",
      expect: { ...p, upPaise: 1 },
      batchId: "batch-0001",
    });
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe("REVISION_CHANGED");
    expect(revisions).toHaveLength(0);
  });

  it("apply saves one entry per month, writes the audit entry, and a repeat adds nothing", async () => {
    const { app, revisions, audit } = build();
    const p = (await preview(app)).body.summary;
    const body = {
      fromPeriod: "2026-06",
      reason: "Fee raised from July",
      expect: p,
      batchId: "batch-0001",
    };
    const go = () =>
      request(app)
        .post("/api/fee-structure/2026-27/revision/apply")
        .set(as("admin"))
        .send(body);
    const first = await go();
    expect(first.status).toBe(200);
    expect(first.body.applied).toBe(4);
    expect(revisions.map((r) => r.deltaPaise)).toEqual([
      20_000, 20_000, 20_000, 20_000,
    ]);
    expect(
      revisions.every(
        (r) => r.dueDate.endsWith("-10") && r.reason === "Fee raised from July",
      ),
    ).toBe(true);
    const entry = audit.find((a) => a.entity === "fee_revision");
    expect(entry).toMatchObject({ reason: "Fee raised from July" });
    // after applying, the posted fees match the chart: a new preview finds nothing, a repeat is refused
    expect((await preview(app)).body.summary.months).toBe(0);
    const again = await go();
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe("REVISION_CHANGED");
    expect(revisions).toHaveLength(4);
  });

  it("only Admin may preview or apply", async () => {
    const { app } = build();
    for (const role of ["principal", "cashier"]) {
      expect((await preview(app, role)).status).toBe(403);
      const res = await request(app)
        .post("/api/fee-structure/2026-27/revision/apply")
        .set(as(role))
        .send({
          fromPeriod: "2026-06",
          reason: "Fee raised",
          expect: { months: 0, upPaise: 0, downPaise: 0 },
          batchId: "batch-0001",
        });
      expect(res.status).toBe(403);
    }
  });

  it("no fee chart for the year gives a clear error, not a crash", async () => {
    const { app } = build();
    const res = await request(app)
      .post("/api/fee-structure/2030-31/revision/preview")
      .set(as("admin"))
      .send({ fromPeriod: "2026-06" });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("NO_FEE_STRUCTURE");
  });
});
