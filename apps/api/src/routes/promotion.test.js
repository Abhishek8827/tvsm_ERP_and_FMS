import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../app.js";
import { loadEnv } from "../config/env.js";
import { createLogger } from "../utils/logger.js";

const T = "tvsm";
const env = loadEnv({
  MONGODB_URI: "mongodb://unused",
  NODE_ENV: "test",
  DEFAULT_TENANT_ID: T,
});
const mk = (id, role) => ({ _id: id, firebaseUid: id, email: `${id}@x.com`, name: id, role, tenantId: T, isActive: true }); // prettier-ignore
const users = { admin: mk('admin', 'admin'), principal: mk('principal', 'principal'), cashier: mk('cashier', 'cashier') }; // prettier-ignore
const as = (t) => ({ Authorization: `Bearer ${t}` });
const hex = (n) => String(n).padStart(24, "0");

let state;
let app;
const stu = (n, classKey, extra = {}) => ({ _id: hex(n), admissionNo: String(n), name: `S${n}`, classKey, section: 'A', status: 'active', isNewAdmission: false, ...extra }); // prettier-ignore

function build(over = {}) {
  state = {
    students: [
      stu(1, "5", { isNewAdmission: true }),
      stu(2, "12"),
      stu(3, "10"),
      stu(4, "3"),
    ],
    decisions: [],
    logs: [],
    run: null,
    busy: false,
    failOn: null,
    sessions: [
      { fy: "2026-27", status: "closed" },
      { fy: "2027-28", status: "open" },
    ],
    audit: [],
    posted: [],
    ...over,
  };
  const promotionStore = {
    activeStudents: async () => state.students.filter((s) => s.status === 'active').map((s) => ({ ...s })), // prettier-ignore
    decisions: async () => state.decisions.map((d) => ({ ...d })),
    loggedStudentIds: async () => state.logs.map((l) => l.studentId),
    getRun: async () => state.run,
    saveDecisions: async ({ rows }) => {
      for (const r of rows) {
        state.decisions = state.decisions.filter(
          (d) => d.studentId !== r.studentId,
        );
        state.decisions.push({ ...r });
      }
      return rows.length;
    },
    clearDecisions: async ({ studentIds }) => {
      state.decisions = state.decisions.filter(
        (d) => !studentIds.includes(d.studentId),
      );
    },
    beginRun: async () => {
      if (state.run?.status === "applied") return { state: "applied" };
      if (state.busy || state.run?.status === "applying")
        return { state: "busy" };
      const resumed = !!state.run;
      state.run = { status: "applying", runId: "run-1" };
      return { state: "started", runId: "run-1", resumed };
    },
    touchRun: async () => {},
    failRun: async () => {
      state.run.status = "failed";
    },
    finishRun: async ({ counts, fees }) => {
      Object.assign(state.run, { status: "applied", counts, fees });
    },
    applyOne: async ({ item }) => {
      const id = String(item.student._id);
      if (state.failOn === id) throw new Error("database went away");
      if (state.logs.some((l) => l.studentId === id)) return "already";
      const s = state.students.find((x) => String(x._id) === id);
      state.logs.push({
        studentId: id,
        outcome: item.outcome,
        before: item.before,
        after: item.after,
      });
      Object.assign(s, item.after);
      return "moved";
    },
    continuingStudents: async () =>
      state.students.filter((s) => state.logs.some((l) => l.studentId === String(s._id) && ['promote', 'keep'].includes(l.outcome))), // prettier-ignore
    countsByOutcome: async () => {
      const c = { promote: 0, keep: 0, passed_out: 0, left_without_tc: 0 };
      for (const l of state.logs) c[l.outcome] += 1;
      return c;
    },
  };
  app = createApp(env, createLogger("silent"), {
    verifyToken: async (t) => ({ uid: t, role: t, tenantId: T }),
    userStore: {
      findByFirebaseUid: async (_t, uid) => users[uid],
      touchLogin: async () => {},
    },
    auditStore: { append: async (e) => state.audit.push(e) },
    sessionStore: {
      isClosed: async () => false,
      list: async () => state.sessions,
    },
    settingsLockStore: { verify: async ({ pin }) => (pin === '1234' ? { ok: true } : { wrong: true, triesLeft: 4 }) }, // prettier-ignore
    promotionStore,
    feeStore: {
      get: async () => ({
        classFees: ['3', '6', '11', '12'].map((classKey) => ({ classKey, monthlyTuitionPaise: 100000, admissionPaise: 500000 })), // prettier-ignore
        villages: [],
        formFeePaise: 30000,
      }),
    },
    chargeStore: {
      postMany: async (_t, studentId, fy, list) => {
        state.posted.push({ studentId, fy, list });
        return list.length;
      },
    },
  });
}
const put = (decisions, who = 'admin') => request(app).put('/api/promotion/decisions').set(as(who)).send({ fy: '2026-27', decisions }); // prettier-ignore
const apply = (who = 'admin', body = {}) => request(app).post('/api/promotion/apply').set(as(who)).send({ fy: '2026-27', confirmText: '2026-27', pin: '1234', ...body }); // prettier-ignore
const markAll = () =>
  put([
    { studentId: hex(1), outcome: "promote" },
    { studentId: hex(2), outcome: "passed_out" },
    { studentId: hex(3), outcome: "promote", toStream: "SCIENCE" },
    { studentId: hex(4), outcome: "keep" },
  ]);
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-08-10T10:00:00+05:30")); // a month into the new year: June to August are due
  build();
});
afterEach(() => vi.useRealTimers());

describe("promotion: who can do what", () => {
  it("Admin and Principal can look; the Cashier cannot; only the Admin can mark or apply", async () => {
    expect(
      (await request(app).get("/api/promotion?fy=2026-27").set(as("admin")))
        .status,
    ).toBe(200);
    expect(
      (await request(app).get("/api/promotion?fy=2026-27").set(as("principal")))
        .status,
    ).toBe(200);
    expect(
      (await request(app).get("/api/promotion?fy=2026-27").set(as("cashier")))
        .status,
    ).toBe(403);
    expect(
      (await put([{ studentId: hex(1), outcome: "keep" }], "principal")).status,
    ).toBe(403);
    expect(
      (await put([{ studentId: hex(1), outcome: "keep" }], "cashier")).status,
    ).toBe(403);
    expect((await apply("principal")).status).toBe(403);
    expect((await apply("cashier")).status).toBe(403);
    expect(
      (await request(app).post("/api/promotion/apply").send({})).status,
    ).toBe(401);
  });
});

describe("marking outcomes", () => {
  it("saves valid calls and shows them in the list with the counts", async () => {
    expect((await markAll()).body).toMatchObject({ saved: 4, cleared: 0 });
    const r = await request(app)
      .get("/api/promotion?fy=2026-27")
      .set(as("principal"));
    expect(r.body.counts).toMatchObject({ promote: 2, keep: 1, passed_out: 1, left_without_tc: 0, unmarked: 0, invalid: 0 }); // prettier-ignore
    expect(r.body.rows.find((x) => x.admissionNo === "2")).toMatchObject({
      outcome: "passed_out",
    });
  });
  it("a call can be changed and taken back (null) until the promotion is applied", async () => {
    await markAll();
    await put([
      { studentId: hex(4), outcome: "left_without_tc" },
      { studentId: hex(1), outcome: null },
    ]);
    expect(state.decisions.find((d) => d.studentId === hex(4)).outcome).toBe(
      "left_without_tc",
    );
    expect(state.decisions.some((d) => d.studentId === hex(1))).toBe(false);
  });
  it("refuses rule-breaking calls and saves NOTHING (all or none)", async () => {
    const r = await put([
      { studentId: hex(4), outcome: "keep" }, // fine
      { studentId: hex(2), outcome: "promote" }, // class 12 cannot be promoted
      { studentId: hex(3), outcome: "promote" }, // 10 -> 11 needs a stream
      { studentId: hex(1), outcome: "passed_out" }, // class 5
    ]);
    expect(r.status).toBe(422);
    expect(r.body.error.code).toBe("BAD_OUTCOMES");
    expect(r.body.error.fields.problems).toHaveLength(3);
    expect(state.decisions).toEqual([]);
  });
  it("refuses a student who is not active (for example one who took a TC)", async () => {
    build({
      students: [
        stu(1, "5", { status: "inactive", inactiveReason: "left_with_tc" }),
      ],
    });
    expect((await put([{ studentId: hex(1), outcome: "keep" }])).status).toBe(
      422,
    );
  });
  it("rejects bad ids, unknown outcomes and empty lists", async () => {
    expect((await put([{ studentId: "x", outcome: "keep" }])).status).toBe(400);
    expect((await put([{ studentId: hex(1), outcome: "fly" }])).status).toBe(
      400,
    );
    expect((await put([])).status).toBe(400);
  });
  it("outcomes cannot change once the promotion has started or finished", async () => {
    state.run = { status: "applied" };
    expect(
      (await put([{ studentId: hex(1), outcome: "keep" }])).body.error.code,
    ).toBe("PROMOTION_STARTED");
  });
});

describe("preview", () => {
  it("lists unmarked students and blocks until every active student has an outcome", async () => {
    await put([{ studentId: hex(1), outcome: "keep" }]);
    const r = await request(app)
      .get("/api/promotion/preview?fy=2026-27")
      .set(as("principal"));
    expect(r.body.ready).toBe(false);
    expect(r.body.checks.filter((c) => !c.ok).map((c) => c.key)).toEqual([
      "marked",
    ]);
    expect(r.body.unmarked.map((s) => s.admissionNo)).toEqual(["2", "3", "4"]);
  });
  it("is ready when all are marked and the old year is closed", async () => {
    await markAll();
    expect((await request(app).get('/api/promotion/preview?fy=2026-27').set(as('admin'))).body.ready).toBe(true); // prettier-ignore
  });
});

describe("apply", () => {
  it("needs the typed year and the right PIN", async () => {
    await markAll();
    expect((await apply("admin", { confirmText: "2026" })).status).toBe(422);
    expect((await apply("admin", { pin: "9999" })).status).toBe(403);
    expect(state.logs).toEqual([]);
  });
  it("is refused until the old year is CLOSED (promotion only after close)", async () => {
    await markAll();
    state.sessions = [
      { fy: "2026-27", status: "open" },
      { fy: "2027-28", status: "open" },
    ];
    const r = await apply();
    expect(r.status).toBe(409);
    expect(r.body.error.fields.checks).toContain("closed");
    expect(state.logs).toEqual([]);
  });
  it("is refused with a list of what is missing when someone is unmarked", async () => {
    await put([{ studentId: hex(1), outcome: "keep" }]);
    const r = await apply();
    expect(r.body.error.code).toBe("PROMOTION_NOT_READY");
    expect(r.body.error.fields.checks).toContain("marked");
    expect(state.logs).toEqual([]);
  });
  it("promotes, keeps, passes out: the data is exactly right", async () => {
    await markAll();
    const r = await apply();
    expect(r.status).toBe(200);
    expect(r.body.counts).toEqual({
      promote: 2,
      keep: 1,
      passed_out: 1,
      left_without_tc: 0,
    });
    const by = (n) => state.students.find((s) => s.admissionNo === String(n));
    expect(by(1)).toMatchObject({
      classKey: "6",
      section: null,
      isNewAdmission: false,
      status: "active",
    });
    expect(by(2)).toMatchObject({
      classKey: "12",
      status: "inactive",
      inactiveReason: "passed_out",
    });
    expect(by(3)).toMatchObject({
      classKey: "11",
      stream: "SCIENCE",
      section: null,
    });
    expect(by(4)).toMatchObject({
      classKey: "3",
      section: "A",
      status: "active",
    });
  });
  it("writes a log entry per student (before and after) and audits started, applied", async () => {
    await markAll();
    await apply();
    expect(state.logs).toHaveLength(4);
    expect(state.logs.find((l) => l.studentId === hex(1))).toMatchObject({
      before: { classKey: "5" },
      after: { classKey: "6" },
    });
    expect(
      state.audit
        .filter((a) => a.entity === "promotion")
        .map((a) => a.newValue.stage),
    ).toEqual(["started", "applied"]);
  });
  it("posts the new year fees for students who carry on, to the NEW year; never for passed-out", async () => {
    await markAll();
    await apply();
    expect(state.posted.every((p) => p.fy === "2027-28")).toBe(true);
    expect(state.posted[0].list.map((c) => c.period)).toEqual([
      "2027-06",
      "2027-07",
      "2027-08",
    ]);
    expect(state.posted.map((p) => p.studentId).sort()).toEqual([
      hex(1),
      hex(3),
      hex(4),
    ]);
  });
  it("NO admission or form fee is posted to a promoted new-admission student (it was paid last year)", async () => {
    await put([{ studentId: hex(1), outcome: 'promote' }, { studentId: hex(2), outcome: 'keep' }, { studentId: hex(3), outcome: 'keep' }, { studentId: hex(4), outcome: 'keep' }]); // prettier-ignore
    await apply();
    const s1 = state.students.find((s) => s.admissionNo === "1");
    expect(s1.isNewAdmission).toBe(false); // the flag that would add admission + form fee
    const heads = state.posted.flatMap((p) => p.list.map((c) => c.head));
    expect(heads).not.toContain("admission");
    expect(heads).not.toContain("form");
    expect(heads).toContain("tuition"); // but the class fee IS posted, by the NEW class
  });
  it("running it again (double click) is refused and changes nothing", async () => {
    await markAll();
    await apply();
    const classes = state.students.map((s) => s.classKey);
    const again = await apply();
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe("PROMOTION_NOT_READY"); // "already promoted" fails the once-check
    expect(state.students.map((s) => s.classKey)).toEqual(classes);
    expect(state.logs).toHaveLength(4);
  });
  it("a second run while one is running is refused", async () => {
    await markAll();
    build({ busy: true, decisions: state.decisions });
    await markAll();
    const r = await apply();
    expect(r.body.error.code).toBe("PROMOTION_IN_PROGRESS");
    expect(state.logs).toEqual([]);
  });
  it("a failure half way: not marked applied, audited; the retry RESUMES and nobody moves twice", async () => {
    await markAll();
    state.failOn = hex(3);
    const bad = await apply();
    expect(bad.status).toBe(500);
    expect(state.run.status).toBe("failed");
    expect(
      state.audit
        .filter((a) => a.entity === "promotion")
        .map((a) => a.newValue.stage),
    ).toEqual(["started", "failed"]);
    const movedBefore = state.logs.map((l) => l.studentId);
    state.failOn = null;
    const ok = await apply();
    expect(ok.status).toBe(200);
    expect(state.run.status).toBe("applied");
    expect(state.logs).toHaveLength(4);
    expect(new Set(state.logs.map((l) => l.studentId)).size).toBe(4);
    // a student moved in the failed attempt is still only one class up
    for (const id of movedBefore.filter((x) => x === hex(1)))
      expect(state.students.find((s) => s._id === id).classKey).toBe("6");
  });
});

describe("a student who took a TC", () => {
  it("is already inactive: not listed, not counted, not touched", async () => {
    build({
      students: [
        stu(1, "5"),
        stu(9, "8", { status: "inactive", inactiveReason: "left_with_tc" }),
      ],
    });
    await put([{ studentId: hex(1), outcome: "keep" }]);
    const list = await request(app)
      .get("/api/promotion?fy=2026-27")
      .set(as("admin"));
    expect(list.body.rows.map((x) => x.admissionNo)).toEqual(["1"]);
    expect((await apply()).status).toBe(200);
    expect(state.students.find((s) => s.admissionNo === '9')).toMatchObject({ classKey: '8', status: 'inactive', inactiveReason: 'left_with_tc' }); // prettier-ignore
  });
});
