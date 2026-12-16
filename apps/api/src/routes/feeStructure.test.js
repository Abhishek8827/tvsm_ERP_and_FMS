import { getFinancialYear, nextFy } from "@erp/shared";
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
function build() {
  const audit = [];
  const saved = {};
  const moved = [];
  const posted = { monthly: false };
  const auth = {
    verifyToken: async (t) => ({ uid: t, role: t, tenantId: TENANT }),
    sessionStore: { isClosed: async () => false }, // closed-session guard asks this on every write
    userStore: {
      findByFirebaseUid: async (_t, uid) => users[uid],
      touchLogin: async () => {},
    },
    auditStore: { append: async (e) => audit.push(e) },
    feeStore: {
      // like the real store: get = final only, getAny = draft too
      get: async (_t, fy) => (saved[fy]?.draft ? null : (saved[fy] ?? null)),
      getAny: async (_t, fy) => saved[fy] ?? null,
      save: async (_t, fy, d) => (saved[fy] = { ...saved[fy], fy, ...d }), // like the real $set: untouched fields stay
      setDueDay: async (_t, fy, dueDay) =>
        (saved[fy] = { ...saved[fy], dueDay }),
    },
    chargeStore: {
      hasMonthlyCharges: async () => posted.monthly,
      headHasCharges: async (_t, _fy, head) =>
        posted.heads?.includes(head) ?? false,
      moveMonthlyDueDay: async (...a) => {
        moved.push(a);
        return 4;
      },
    },
  };
  return {
    app: createApp(env, createLogger("silent"), auth),
    audit,
    saved,
    moved,
    posted,
  };
}
const as = (t) => ({ Authorization: `Bearer ${t}` });
const chart = {
  classFees: [
    { classKey: "NURSERY", monthlyTuitionPaise: 70000, admissionPaise: 100000 },
  ],
  formFeePaise: 10000,
  villages: [{ name: "Siwal", monthlyPaise: 70000 }],
};

describe("late fee on the chart", () => {
  const putChart = (app, extra) =>
    request(app)
      .put("/api/fee-structure/2026-27")
      .set(as("admin"))
      .send({ ...chart, ...extra });
  it("the Admin sets school and bus late fee apart; a draft keeps one rate for the whole year", async () => {
    const { app } = build();
    const r = await putChart(app, {
      lateFeeSchoolPaise: 5000,
      lateFeeTransportPaise: 3000,
    });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({
      lateFeeSchoolPaise: 5000,
      lateFeeTransportPaise: 3000,
      lateFeeRates: [
        { fromPeriod: "2026-06", schoolPaise: 5000, transportPaise: 3000 },
      ],
    });
    const again = await putChart(app, { lateFeeSchoolPaise: 6000 });
    expect(again.body.lateFeeRates).toEqual([
      { fromPeriod: "2026-06", schoolPaise: 6000, transportPaise: 3000 },
    ]);
  });
  it("a chart with no late fee set has none; amounts must be whole paise and not negative", async () => {
    const { app } = build();
    const r = await putChart(app, {});
    expect(r.body.lateFeeSchoolPaise).toBe(0);
    expect(r.body.lateFeeRates).toEqual([]);
    expect((await putChart(app, { lateFeeSchoolPaise: -1 })).status).toBe(400);
    expect((await putChart(app, { lateFeeSchoolPaise: 10.5 })).status).toBe(
      400,
    );
  });
  it("Cashier and Principal cannot change it", async () => {
    const { app } = build();
    for (const who of ["cashier", "principal"])
      expect(
        (
          await request(app)
            .put("/api/fee-structure/2026-27")
            .set(as(who))
            .send({ ...chart, lateFeeSchoolPaise: 100 })
        ).status,
      ).toBe(403);
  });
});

describe("fee structure API", () => {
  it("404 when the year has no chart yet", async () => {
    expect(
      (
        await request(build().app)
          .get("/api/fee-structure/2026-27")
          .set(as("cashier"))
      ).status,
    ).toBe(404);
  });
  it("403 when Principal or Cashier tries to change it", async () => {
    const { app } = build();
    for (const r of ["principal", "cashier"])
      expect(
        (
          await request(app)
            .put("/api/fee-structure/2026-27")
            .set(as(r))
            .send(chart)
        ).status,
      ).toBe(403);
  });
  it("Admin saves it, defaults apply, audit written, Cashier can read", async () => {
    const { app, audit } = build();
    const res = await request(app)
      .put("/api/fee-structure/2026-27")
      .set(as("admin"))
      .send(chart);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      dueDay: 10,
      graceDays: 10,
    });
    expect(audit.at(-1)).toMatchObject({
      action: "create",
      entity: "fee_structure",
    });
    expect(res.body.draft).toBe(true);
    const read = () =>
      request(app).get("/api/fee-structure/2026-27").set(as("cashier"));
    expect((await read()).status).toBe(404); // a draft is not a fee yet
    await request(app)
      .post("/api/fee-structure/2026-27/finalize")
      .set(as("admin"))
      .expect(200);
    expect((await read()).status).toBe(200);
  });
  it("rejects rupee decimals (money must be whole paise)", async () => {
    const { app } = build();
    const bad = { ...chart, formFeePaise: 100.5 };
    expect(
      (
        await request(app)
          .put("/api/fee-structure/2026-27")
          .set(as("admin"))
          .send(bad)
      ).status,
    ).toBe(400);
  });
});

describe("due day setting", () => {
  const ok = {
    dueDay: 5,
    reason: "Board decision",
    confirm: "CHANGE DUE DATE",
  };
  const put = (app, who, b) =>
    request(app).put("/api/fee-structure/2026-27/due-day").set(as(who)).send(b);
  async function withChart() {
    const ctx = build();
    await request(ctx.app)
      .put("/api/fee-structure/2026-27")
      .set(as("admin"))
      .send(chart);
    return ctx;
  }
  it("only Admin can change it", async () => {
    const { app } = await withChart();
    for (const r of ["principal", "cashier"])
      expect((await put(app, r, ok)).status).toBe(403);
  });
  it("needs the reason and the typed confirmation", async () => {
    const { app } = await withChart();
    expect((await put(app, "admin", { ...ok, reason: "x" })).status).toBe(400);
    expect((await put(app, "admin", { ...ok, confirm: "yes" })).status).toBe(
      400,
    );
    expect((await put(app, "admin", { ...ok, dueDay: 31 })).status).toBe(400);
  });
  it("changes the day, moves only unpaid-future months, and writes an audit entry", async () => {
    const { app, audit, moved } = await withChart();
    const r = await put(app, "admin", ok);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ dueDay: 5, chargesMoved: 4 });
    expect(moved[0].slice(1, 3)).toEqual(["2026-27", 5]);
    expect(audit.at(-1)).toMatchObject({
      entity: "fee_structure",
      reason: "Board decision",
      oldValue: { dueDay: 10 },
      newValue: { dueDay: 5, chargesMoved: 4 },
    });
  });
  it("saving the fee chart never changes the due day", async () => {
    const { app } = await withChart();
    await put(app, "admin", ok);
    const r = await request(app)
      .put("/api/fee-structure/2026-27")
      .set(as("admin"))
      .send({ ...chart, dueDay: 20 });
    expect(r.body.dueDay).toBe(5);
  });
  it("404 when the year has no chart", async () => {
    expect((await put(build().app, "admin", ok)).status).toBe(404);
  });

  describe("Fee Settings: billing months", () => {
    it("saves the months and returns them in school order", async () => {
      const { app } = build();
      const res = await request(app)
        .put("/api/fee-structure/2026-27")
        .set(as("admin"))
        .send({
          ...chart,
          billingMonths: [3, 4, 5],
        });
      expect(res.status).toBe(200);
      expect(res.body).not.toHaveProperty("lateFeePaise");
      expect(res.body.billingMonths).toEqual([4, 5, 3]);
    });
    it("a chart saved the old way still reads as TVSM's rules", async () => {
      const { app } = build();
      const res = await request(app)
        .put("/api/fee-structure/2026-27")
        .set(as("admin"))
        .send(chart);
      expect(res.body.billingMonths).toEqual([6, 7, 8, 9, 10, 11, 12, 1, 2, 3]);
    });
    it("billing months cannot change once monthly fees are posted, but the same months can be saved again", async () => {
      const { app, posted } = build();
      await request(app)
        .put("/api/fee-structure/2026-27")
        .set(as("admin"))
        .send({ ...chart, billingMonths: [6, 7, 8] });
      posted.monthly = true;
      const blocked = await request(app)
        .put("/api/fee-structure/2026-27")
        .set(as("admin"))
        .send({ ...chart, billingMonths: [6, 7, 8, 9] });
      expect(blocked.status).toBe(409);
      expect(blocked.body.error.code).toBe("MONTHS_LOCKED");
      const same = await request(app)
        .put("/api/fee-structure/2026-27")
        .set(as("admin"))
        .send({ ...chart, billingMonths: [8, 7, 6] });
      expect(same.status).toBe(200);
      expect(same.body.billingMonths).toEqual([6, 7, 8]);
    });
    it("refuses a bad month", async () => {
      const { app } = build();
      for (const bad of [{ billingMonths: [13] }, { billingMonths: [] }]) {
        const res = await request(app)
          .put("/api/fee-structure/2026-27")
          .set(as("admin"))
          .send({ ...chart, ...bad });
        expect(res.status).toBe(400);
      }
    });
    it("only Admin may change them", async () => {
      const { app } = build();
      const res = await request(app)
        .put("/api/fee-structure/2026-27")
        .set(as("cashier"))
        .send({ ...chart, billingMonths: [6] });
      expect(res.status).toBe(403);
    });
  });
});

describe("the school's own monthly fee heads", () => {
  const lab = {
    label: "Lab Fee",
    receipt: "school",
    classAmounts: [{ classKey: "NURSERY", monthlyPaise: 20000 }],
  };
  const put = (app, customHeads, who = "admin") =>
    request(app)
      .put("/api/fee-structure/2026-27")
      .set(as(who))
      .send({ ...chart, customHeads });

  it("a new head gets its own key, starts this month and is audited", async () => {
    const { app, audit } = build();
    const res = await put(app, [lab]);
    expect(res.status).toBe(200);
    expect(res.body.customHeads[0]).toMatchObject({
      key: "x_labfee",
      label: "Lab Fee",
      receipt: "school",
      active: true,
      classAmounts: [{ classKey: "NURSERY", monthlyPaise: 20000 }],
    });
    expect(res.body.customHeads[0].fromPeriod).toMatch(/^\d{4}-\d{2}$/);
    expect(audit.at(-1).newValue.customHeads).toHaveLength(1);
  });
  it("the Admin picks the start month and the months a new head is billed in", async () => {
    const { app } = build();
    const res = await put(app, [
      { ...lab, fromPeriod: "2026-09", months: ["2026-09", "2026-12"] },
    ]);
    expect(res.status).toBe(200);
    expect(res.body.customHeads[0]).toMatchObject({
      fromPeriod: "2026-09",
      months: ["2026-09", "2026-12"],
    });
  });
  it("refuses a start month or a ticked month outside the year", async () => {
    const { app } = build();
    for (const bad of [
      { fromPeriod: "2025-09" },
      { fromPeriod: "2027-04" },
      { months: ["2026-05"] },
    ])
      expect((await put(app, [{ ...lab, ...bad }])).status).toBe(400);
  });
  it("ticking every month means no limit", async () => {
    const { app } = build();
    const all = Array.from({ length: 10 }, (_, i) =>
      i < 7 ? `2026-${String(i + 6).padStart(2, "0")}` : `2027-0${i - 6}`,
    );
    const res = await put(app, [{ ...lab, months: all }]);
    expect(res.body.customHeads[0].months).toEqual([]);
  });
  it("switching a head on again needs a start month, and only then is it moved", async () => {
    const { app } = build();
    const saved = await put(app, [{ ...lab, fromPeriod: "2026-08" }]);
    const key = saved.body.customHeads[0].key;
    const off = { ...lab, key, active: false };
    expect((await put(app, [off])).body.customHeads[0].fromPeriod).toBe(
      "2026-08",
    );
    const noMonth = await put(app, [{ ...off, active: true }]);
    expect(noMonth.status).toBe(400);
    const on = await put(app, [
      { ...off, active: true, fromPeriod: "2026-11" },
    ]);
    expect(on.body.customHeads[0]).toMatchObject({
      active: true,
      fromPeriod: "2026-11",
    });
    // A head that stays on ignores any start month sent with it.
    const stays = await put(app, [{ ...lab, key, fromPeriod: "2026-06" }]);
    expect(stays.body.customHeads[0].fromPeriod).toBe("2026-11");
  });
  it("saving the chart without the list keeps the heads as they were", async () => {
    const { app } = build();
    await put(app, [lab]);
    const res = await request(app)
      .put("/api/fee-structure/2026-27")
      .set(as("admin"))
      .send(chart);
    expect(res.body.customHeads.map((h) => h.key)).toEqual(["x_labfee"]);
  });
  it("renaming keeps the key; amounts and the on/off switch can change", async () => {
    const { app } = build();
    await put(app, [lab]);
    const res = await put(app, [
      {
        ...lab,
        key: "x_labfee",
        label: "Science Lab",
        active: false,
        classAmounts: [{ classKey: "NURSERY", monthlyPaise: 30000 }],
      },
    ]);
    expect(res.body.customHeads[0]).toMatchObject({
      key: "x_labfee",
      label: "Science Lab",
      active: false,
    });
    expect(res.body.customHeads[0].classAmounts[0].monthlyPaise).toBe(30000);
  });
  it("a head cannot be deleted, only switched off", async () => {
    const { app } = build();
    await put(app, [lab]);
    const res = await put(app, []);
    expect(res.status).toBe(400);
    expect(res.body.error.message).toMatch(/cannot be deleted/);
  });
  it("a head with fees already posted cannot move to the other receipt", async () => {
    const { app, posted } = build();
    await put(app, [lab]);
    posted.heads = ["x_labfee"];
    const res = await put(app, [
      { ...lab, key: "x_labfee", receipt: "transport" },
    ]);
    expect(res.status).toBe(400);
    expect(res.body.error.message).toMatch(/other receipt/);
    posted.heads = [];
    expect(
      (await put(app, [{ ...lab, key: "x_labfee", receipt: "transport" }]))
        .status,
    ).toBe(200);
  });
  it("refuses a built-in name, a duplicate name, a name with no letters, an unknown key and a repeated class", async () => {
    const { app } = build();
    for (const bad of [
      [{ ...lab, label: "Tuition" }],
      [{ ...lab, label: "Late fee" }],
      [lab, { ...lab, label: "lab  fee" }],
      [{ ...lab, label: "!!" }],
      [{ ...lab, key: "x_ghost" }],
      [{ ...lab, classAmounts: [lab.classAmounts[0], lab.classAmounts[0]] }],
      [{ ...lab, classAmounts: [{ classKey: "NURSERY", monthlyPaise: 1.5 }] }],
      [{ ...lab, receipt: "other" }],
    ])
      expect((await put(app, bad)).status).toBe(400);
  });
  it("only the Admin can add heads", async () => {
    const { app } = build();
    for (const r of ["principal", "cashier"])
      expect((await put(app, [lab], r)).status).toBe(403);
  });
});

describe("naming and switching off the four standard heads", () => {
  const put = (app, headSettings, who = "admin") =>
    request(app)
      .put("/api/fee-structure/2026-27")
      .set(as(who))
      .send({ ...chart, headSettings });

  it("saves a new name and an off switch, and shows the standard name for the rest", async () => {
    const { app, audit } = build();
    const res = await put(app, {
      tuition: { label: "Monthly Fee" },
      form: { label: "Form Fees", active: false },
    });
    expect(res.status).toBe(200);
    expect(res.body.headSettings.tuition).toEqual({
      label: "Monthly Fee",
      active: true,
    });
    expect(res.body.headSettings.form.active).toBe(false);
    expect(res.body.headSettings.transport).toEqual({
      label: "Transport Fees",
      active: true,
    });
    expect(audit.at(-1).newValue.headSettings.tuition.label).toBe(
      "Monthly Fee",
    );
  });
  it("refuses two heads with one name, and names other receipt lines use", async () => {
    const { app } = build();
    const same = await put(app, {
      tuition: { label: "Fee" },
      form: { label: "fee" },
    });
    expect(same.status).toBe(400);
    const taken = await put(app, { form: { label: "Old Fees" } });
    expect(taken.status).toBe(400);
  });
  it("refuses a name that is too short and an unknown head", async () => {
    const { app } = build();
    expect((await put(app, { tuition: { label: "A" } })).status).toBe(400);
    expect((await put(app, { bogus: { active: false } })).status).toBe(400);
  });
  it("refuses a name an own fee head already has", async () => {
    const { app } = build();
    const res = await request(app)
      .put("/api/fee-structure/2026-27")
      .set(as("admin"))
      .send({
        ...chart,
        headSettings: { tuition: { label: "Lab Fee" } },
        customHeads: [
          { label: "Lab Fee", receipt: "school", classAmounts: [] },
        ],
      });
    expect(res.status).toBe(400);
  });
  it("only the Admin can change them", async () => {
    const { app } = build();
    for (const r of ["principal", "cashier"])
      expect(
        (await put(app, { tuition: { label: "Monthly Fee" } }, r)).status,
      ).toBe(403);
  });
});

describe("stream-wise fees", () => {
  const sf = (paise = 150000, head = "tuition") => [
    { classKey: "11", stream: "SCIENCE", head, paise },
  ];
  const put = (app, streamFees, who = "admin") =>
    request(app)
      .put("/api/fee-structure/2026-27")
      .set(as(who))
      .send({ ...chart, streamFees });

  it("saves the amounts a stream pays and returns them", async () => {
    const { app, audit } = build();
    const res = await put(app, sf());
    expect(res.status).toBe(200);
    expect(res.body.streamFees).toEqual(sf());
    expect(audit.at(-1).newValue.streamFees).toEqual(sf());
  });
  it("refuses the same amount twice and a head that does not exist", async () => {
    const { app } = build();
    expect((await put(app, [...sf(), ...sf(160000)])).status).toBe(400);
    expect((await put(app, sf(100, "x_nothing"))).status).toBe(400);
  });
  it("refuses classes without streams, unknown streams and money that is not whole paise", async () => {
    const { app } = build();
    expect((await put(app, [{ classKey: "9", stream: "SCIENCE", head: "tuition", paise: 1 }])).status).toBe(400); // prettier-ignore
    expect((await put(app, [{ classKey: "11", stream: "MUSIC", head: "tuition", paise: 1 }])).status).toBe(400); // prettier-ignore
    expect((await put(app, sf(1.5))).status).toBe(400);
  });
  it("cannot change after the year's fees are posted, but the same amounts can be saved again", async () => {
    const { app, posted } = build();
    expect((await put(app, sf())).status).toBe(200);
    posted.monthly = true;
    const changed = await put(app, sf(160000));
    expect(changed.status).toBe(409);
    expect(changed.body.error.code).toBe("STREAM_FEES_LOCKED");
    expect((await put(app, sf())).status).toBe(200);
  });
  it("only the Admin can set them", async () => {
    const { app } = build();
    for (const r of ["principal", "cashier"])
      expect((await put(app, sf(), r)).status).toBe(403);
  });
  it("a save that leaves them out keeps what the year has", async () => {
    const { app } = build();
    await put(app, sf());
    const res = await request(app)
      .put("/api/fee-structure/2026-27")
      .set(as("admin"))
      .send(chart);
    expect(res.body.streamFees).toEqual(sf());
  });
});

describe("draft, finalize and copy", () => {
  const thisFy = getFinancialYear(new Date());
  const next = nextFy(thisFy);
  const url = (fy, path = "") => `/api/fee-structure/${fy}${path}`;
  const put = (app, fy, data = chart) =>
    request(app).put(url(fy)).set(as("admin")).send(data);
  const post = (app, path, who = "admin", data = {}) =>
    request(app).post(path).set(as(who)).send(data);

  it("a draft can be edited; once final it is locked", async () => {
    const { app, saved } = build();
    await put(app, next).expect(200);
    await put(app, next, { ...chart, formFeePaise: 20000 }).expect(200);
    const done = await post(app, url(next, "/finalize")).expect(200);
    expect(done.body).toMatchObject({
      draft: false,
      finalizedByName: "admin",
    });
    const locked = await put(app, next, { ...chart, formFeePaise: 1 });
    expect(locked.status).toBe(409);
    expect(locked.body.error.code).toBe("FEES_LOCKED");
    expect(saved[next].formFeePaise).toBe(20000);
    expect((await post(app, url(next, "/finalize"))).status).toBe(409);
  });

  it("copies last year's fees as a draft and never overwrites", async () => {
    const { app, saved } = build();
    saved[thisFy] = { fy: thisFy, ...chart, dueDay: 12, graceDays: 5 };
    const r = await post(app, url(next, "/copy")).expect(201);
    expect(r.body).toMatchObject({ fy: next, draft: true, dueDay: 12 });
    expect(r.body.classFees).toEqual(chart.classFees);
    const again = await post(app, url(next, "/copy"));
    expect(again.body.error.code).toBe("ALREADY_EXISTS");
  });

  it("copy needs a finalized last year, and only this or next year", async () => {
    const { app, saved } = build();
    saved[thisFy] = { fy: thisFy, ...chart, draft: true };
    const r = await post(app, url(next, "/copy"));
    expect(r.body.error.code).toBe("NOTHING_TO_COPY");
    const far = await post(app, url(nextFy(next), "/copy"));
    expect(far.body.error.code).toBe("YEAR_NOT_ALLOWED");
  });

  it("only the Admin copies, finalizes or changes fees", async () => {
    const { app } = build();
    for (const who of ["principal", "cashier"])
      for (const path of [
        "/copy",
        "/finalize",
        "/change/preview",
        "/change/apply",
      ])
        expect((await post(app, url(next, path), who)).status).toBe(403);
  });
});

describe("changing locked fees (from a chosen month forward)", () => {
  // One student: two tuition months, form fee and the school's lab fee already posted.
  function buildPosted() {
    const audit = [];
    const revisions = [];
    let chartNow = {
      fy: "2026-27",
      classFees: [
        { classKey: "5", monthlyTuitionPaise: 100000, admissionPaise: 200000 },
      ],
      formFeePaise: 10000,
      villages: [],
      dueDay: 10,
      graceDays: 10,
      customHeads: [
        {
          key: "x_lab",
          label: "Lab fee",
          receipt: "school",
          active: true,
          classAmounts: [{ classKey: "5", monthlyPaise: 5000 }],
        },
      ],
    };
    const charge = (id, head, period, amountPaise) => ({
      _id: id,
      studentId: "s1",
      head,
      period,
      dueDate: "2026-06-10",
      amountPaise,
    });
    const rows = [
      charge("c1", "tuition", "2026-06", 100000),
      charge("c2", "tuition", "2026-07", 100000),
      charge("c3", "admission", "once", 200000),
      charge("c4", "form", "once", 10000),
      charge("c5", "x_lab", "2026-06", 5000),
    ];
    const deps = {
      sessionStore: { isClosed: async () => false },
      verifyToken: async (t) => ({ uid: t, role: t, tenantId: TENANT }),
      userStore: {
        findByFirebaseUid: async (_t, uid) => users[uid],
        touchLogin: async () => {},
      },
      auditStore: { append: async (e) => audit.push(e) },
      feeStore: {
        get: async () => chartNow,
        getAny: async () => chartNow,
        save: async (_t, _fy, d) => (chartNow = { ...chartNow, ...d }),
      },
      studentStore: {
        activeForPlan: async () => [
          {
            _id: "s1",
            name: "A",
            admissionNo: "1",
            classKey: "5",
            isNewAdmission: true,
          },
        ],
      },
      chargeStore: {
        hasMonthlyCharges: async () => true,
        headHasCharges: async () => true,
        feeChargesForYear: async () => rows,
        saveRevisions: async (_t, docs) => {
          revisions.push(...docs);
          return docs.length;
        },
      },
    };
    return {
      app: createApp(env, createLogger("silent"), deps),
      audit,
      revisions,
      chartNow: () => chartNow,
    };
  }
  const newChart = {
    classFees: [
      { classKey: "5", monthlyTuitionPaise: 110000, admissionPaise: 250000 },
    ],
    formFeePaise: 12000,
    villages: [],
    customHeads: [
      {
        key: "x_lab",
        label: "Lab fee",
        receipt: "school",
        active: true,
        classAmounts: [{ classKey: "5", monthlyPaise: 6000 }],
      },
    ],
  };
  const send = (app, path, data) =>
    request(app)
      .post(`/api/fee-structure/2026-27/change/${path}`)
      .set(as("admin"))
      .send(data);

  it("preview covers every fee head and saves nothing", async () => {
    const { app, revisions, chartNow } = buildPosted();
    const r = await send(app, "preview", {
      chart: newChart,
      fromPeriod: "2026-06",
    }).expect(200);
    expect(r.body.summary).toEqual({
      students: 1,
      months: 5,
      upPaise: 10000 + 10000 + 50000 + 2000 + 1000,
      downPaise: 0,
    });
    expect(revisions).toHaveLength(0);
    expect(chartNow().formFeePaise).toBe(10000);
  });

  it("a change from July leaves June, and the one-time fees, as billed", async () => {
    const { app, revisions } = buildPosted();
    const r = await send(app, "preview", {
      chart: newChart,
      fromPeriod: "2026-07",
    }).expect(200);
    // only July tuition is later than the start month (the lab fee is posted for June only)
    expect(r.body.summary).toEqual({
      students: 1,
      months: 1,
      upPaise: 10000,
      downPaise: 0,
    });
    expect(r.body.rows.map((x) => [x.head, x.period])).toEqual([
      ["tuition", "2026-07"],
    ]);
    const ok = await send(app, "apply", {
      chart: newChart,
      fromPeriod: "2026-07",
      reason: "From July",
      batchId: "batch-0002",
      expect: r.body.summary,
    }).expect(200);
    expect(ok.body.applied).toBe(1);
    expect(revisions.map((x) => x.period)).toEqual(["2026-07"]);
  });
  it("a new late fee amount starts from the chosen month; earlier months keep theirs", async () => {
    const { app, chartNow } = buildPosted();
    chartNow().lateFeeRates = [
      { fromPeriod: "2026-06", schoolPaise: 5000, transportPaise: 3000 },
    ];
    const r = await send(app, "preview", {
      chart: { ...newChart, lateFeeSchoolPaise: 8000 },
      fromPeriod: "2026-08",
    }).expect(200);
    const ok = await send(app, "apply", {
      chart: { ...newChart, lateFeeSchoolPaise: 8000 },
      fromPeriod: "2026-08",
      reason: "Late fee raised",
      batchId: "batch-0003",
      expect: r.body.summary,
    }).expect(200);
    expect(ok.body.lateFeeRates).toEqual([
      { fromPeriod: "2026-06", schoolPaise: 5000, transportPaise: 3000 },
      { fromPeriod: "2026-08", schoolPaise: 8000, transportPaise: 3000 },
    ]);
    expect(ok.body.lateFeeSchoolPaise).toBe(8000);
    expect(ok.body.lateFeeTransportPaise).toBe(3000);
  });
  it("a start month is required", async () => {
    const { app } = buildPosted();
    expect((await send(app, "preview", { chart: newChart })).status).toBe(400);
  });

  it("apply needs a reason and the same picture, then saves and recalculates", async () => {
    const { app, revisions, chartNow, audit } = buildPosted();
    const expectSummary = { months: 5, upPaise: 73000, downPaise: 0 };
    const input = {
      chart: newChart,
      fromPeriod: "2026-06",
      batchId: "batch-0001",
      expect: expectSummary,
    };
    expect((await send(app, "apply", input)).status).toBe(400); // no reason
    const stale = await send(app, "apply", {
      ...input,
      reason: "Management decision",
      expect: { ...expectSummary, upPaise: 1 },
    });
    expect(stale.body.error.code).toBe("REVISION_CHANGED");
    expect(chartNow().formFeePaise).toBe(10000);

    const ok = await send(app, "apply", {
      ...input,
      reason: "Management decision",
    }).expect(200);
    expect(ok.body).toMatchObject({ applied: 5, draft: false });
    expect(chartNow().formFeePaise).toBe(12000);
    expect(revisions.map((x) => x.head).sort()).toEqual([
      "admission",
      "form",
      "tuition",
      "tuition",
      "x_lab",
    ]);
    expect(audit.map((a) => a.entity)).toEqual([
      "fee_structure",
      "fee_revision",
    ]);
  });
});
