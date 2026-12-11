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
      get: async (_t, fy) => saved[fy] ?? null,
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
    expect(
      (await request(app).get("/api/fee-structure/2026-27").set(as("cashier")))
        .status,
    ).toBe(200);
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
