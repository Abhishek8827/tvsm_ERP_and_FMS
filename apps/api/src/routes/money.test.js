import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ExpenseRuleError } from "@erp/shared";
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
  ["admin", "principal", "cashier", "accountant"].map((r) => [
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
const ID = "a".repeat(24);
const ID2 = "c".repeat(24);
const EMP = "e".repeat(24);
const doc = {
  _id: ID,
  number: "EXP-FY2026-27/0001",
  voucherNumber: "EXP-FY2026-27/0001",
  payments: [],
  reversals: [],
  adjustments: [],
  status: "pending",
  voucherId: ID,
  targetId: ID,
  kind: "payment",
};

/** Fake store: these tests are about WHO may call what and how input is checked. The money rules
 * themselves are unit-tested in packages/shared and exercised on a real database in moneyStore.db.test.js. */
function makeStore() {
  const list = async () => ({ rows: [], total: 0, totals: {} });
  return {
    overview: vi.fn(async () => ({
      cashPaise: 100,
      pettyPaise: 50,
      banks: [],
      unassignedReceiptsPaise: 0,
    })),
    setOpening: async () => doc,
    listBanks: async () => [
      { _id: ID, name: "IDFC", last4: "1234", defaultForModes: ["upi"] },
    ],
    createBank: async () => doc,
    updateBank: async () => doc,
    listHeads: async () => [
      { _id: ID, name: "Stationery", active: true },
      { _id: ID2, name: "Salaries", active: true, staffPayment: true },
    ],
    salaryVouchered: vi.fn(async () => new Map()),
    headSummary: async () => [
      {
        headId: ID,
        vouchersPaise: 100000,
        paidPaise: 40000,
        balanceDuePaise: 60000,
      },
    ],
    createHead: async () => ({ _id: ID, name: "Stationery", active: true }),
    updateHead: async () => ({ _id: ID, name: "Stationery", active: false }),
    deleteHead: async () => ({ _id: ID, name: "Stationery" }),
    listVouchers: list,
    getVoucher: async () => ({
      ...doc,
      payments: [],
      reversals: [],
      refunds: [],
    }),
    createVoucher: vi.fn(async () => ({ voucher: doc, replay: false })),
    addAdjustment: async () => doc,
    createRefund: vi.fn(async () => ({
      refund: { ...doc, seq: 1, amountPaise: 1000 },
      replay: false,
    })),
    createPayment: vi.fn(async () => ({
      payment: { ...doc, seq: 1 },
      replay: false,
    })),
    listPayments: list,
    updateVoucher: vi.fn(async () => ({
      voucher: doc,
      changed: ["particulars"],
    })),
    pettySummary: async () => ({ balancePaise: 4200, last: [] }),
    listPetty: list,
    createPetty: vi.fn(async () => ({
      entry: { ...doc, seq: 1 },
      replay: false,
    })),
    listTransfers: list,
    createTransfer: async () => ({ transferId: "k".repeat(10), replay: false }),
  };
}
function build() {
  const audit = [];
  const moneyStore = makeStore();
  const auth = {
    verifyToken: async (t) => ({ uid: t, role: t, tenantId: TENANT }),
    sessionStore: { isClosed: async () => false }, // closed-session guard asks this on every write
    userStore: {
      findByFirebaseUid: async (_t, uid) => users[uid],
      touchLogin: async () => {},
    },
    auditStore: { append: async (e) => audit.push(e) },
    moneyStore,
    employeeStore: {
      forPayroll: async (_t, ids) =>
        ids.includes(EMP) ? [{ _id: EMP, empCode: "7", name: "Sunita" }] : [],
    },
    payrollStore: {
      findFinalRun: async (_t, m) =>
        m === "2026-10"
          ? { rows: [{ employeeId: EMP, summary: { netPaise: 2500000 } }] }
          : null,
    },
  };
  return {
    app: createApp(env, createLogger("silent"), auth),
    moneyStore,
    audit,
  };
}
const as = (t) => ({ Authorization: `Bearer ${t}` });
const send = (app, method, path, who, body, withKey = true) => {
  let r = request(app)[method](`/api${path}`).set(as(who));
  if (withKey)
    r = r.set(
      "Idempotency-Key",
      `key-${Math.random().toString(36).slice(2)}-abcdef`,
    );
  return body ? r.send(body) : r;
};

const voucher = {
  date: "2026-06-01",
  headId: ID,
  payeeName: "Sharma Stores",
  particulars: "Chairs",
  amountPaise: 90000,
};
const payment = {
  date: "2026-06-01",
  amountPaise: 50000,
  mode: "bank",
  bankId: ID,
  authorisedBy: "President",
};
const refund = {
  date: "2026-06-02",
  amountPaise: 1000,
  mode: "cash",
  reason: "Paid twice by mistake",
};
const petty = {
  date: "2026-06-01",
  payeeName: "Raju",
  particulars: "Tea",
  amountPaise: 20000,
};
// [method, path, body, who is allowed]
const MATRIX = [
  ["get", "/money/overview", null, ["admin", "principal", "accountant"]],
  [
    "post",
    "/money/opening",
    { account: "cash", amountPaise: 100000 },
    ["admin"],
  ],
  [
    "get",
    "/banks/options",
    null,
    ["admin", "principal", "cashier", "accountant"],
  ],
  ["post", "/banks", { name: "IDFC", openingPaise: 100000 }, ["admin"]],
  ["patch", `/banks/${ID}`, { active: false }, ["admin"]],
  ["get", "/expense-heads", null, ["admin", "principal", "accountant"]],
  ["get", "/expense-heads/summary", null, ["admin", "principal", "accountant"]],
  ["get", `/vouchers?headId=${ID}`, null, ["admin", "principal", "accountant"]],
  ["post", "/expense-heads", { name: "Stationery" }, ["admin"]],
  ["patch", `/expense-heads/${ID}`, { active: false }, ["admin"]],
  ["delete", `/expense-heads/${ID}`, null, ["admin"]],
  ["get", "/vouchers", null, ["admin", "principal", "accountant"]],
  ["get", `/vouchers/${ID}`, null, ["admin", "principal", "accountant"]],
  ["post", "/vouchers", voucher, ["admin", "accountant"]],
  [
    "post",
    `/vouchers/${ID}/adjustments`,
    { amountPaise: 100, reason: "Discount", remark: "Vendor agreed" },
    ["admin", "accountant"],
  ],
  ["post", `/vouchers/${ID}/payments`, payment, ["admin", "accountant"]],
  [
    "post",
    `/vouchers/${ID}/payments/${ID}/refunds`,
    refund,
    ["admin", "accountant"],
  ],
  [
    "patch",
    `/vouchers/${ID}`,
    { particulars: "Chairs and tables" },
    ["admin", "accountant"],
  ],
  ["get", "/expense-payments", null, ["admin", "principal", "accountant"]],
  ["get", "/petty/summary", null, ["admin", "principal", "accountant"]],
  ["get", "/petty", null, ["admin", "principal", "accountant"]],
  ["post", "/petty", petty, ["admin", "accountant"]],
  ["get", "/transfers", null, ["admin", "principal", "accountant"]],
  [
    "post",
    "/transfers",
    { from: "cash", to: "petty", amountPaise: 100000 },
    ["admin", "accountant"],
  ],
];

describe("server-side permissions for expenses, petty cash and balances", () => {
  it.each(MATRIX)(
    "%s %s is allowed only for %j roles",
    async (method, path, body, allowed) => {
      const { app } = build();
      for (const who of ["admin", "principal", "cashier", "accountant"]) {
        const r = await send(app, method, path, who, body);
        if (allowed.includes(who))
          expect([200, 201], `${who} should be allowed`).toContain(r.status);
        else expect(r.status, `${who} must get 403`).toBe(403);
      }
      expect(
        (await send(app, method, path, "nobody-token-without-user", body))
          .status,
      ).not.toBe(200);
    },
  );

  it("nothing is open without signing in", async () => {
    const { app } = build();
    for (const [method, path] of MATRIX)
      expect((await request(app)[method](`/api${path}`)).status).toBe(401);
  });
});

describe("what the Cashier can and cannot see", () => {
  it("the Cashier has no petty cash, no balances and no PIN: every such door is 403 or gone", async () => {
    const { app } = build();
    for (const [method, path] of [
      ["get", "/petty/summary"],
      ["get", "/petty"],
      ["get", "/money/overview"],
      ["get", "/transfers"],
    ])
      expect((await send(app, method, path, "cashier")).status, path).toBe(403);
    // The PIN feature was removed completely: these routes no longer exist.
    expect(
      (
        await send(app, "post", "/money/cashier-view", "cashier", {
          pin: "1234",
        })
      ).status,
    ).toBe(404);
    expect((await send(app, "get", "/cashier-pin", "admin")).status).toBe(404);
    expect(
      (await send(app, "put", "/cashier-pin", "admin", { pin: "1234" })).status,
    ).toBe(404);
  });

  it("the Cashier can still see bank NAMES (and nothing else) to choose the bank on Collect Fee", async () => {
    const { app } = build();
    const r = await send(app, "get", "/banks/options", "cashier");
    expect(r.status).toBe(200);
    expect(JSON.stringify(r.body)).not.toMatch(/balance|opening/i);
  });
});

describe("input checks", () => {
  let ctx;
  beforeEach(() => {
    ctx = build();
  });

  it("money-creating calls need an Idempotency-Key", async () => {
    for (const [path, body] of [
      ["/vouchers", voucher],
      [`/vouchers/${ID}/payments`, payment],
      [`/vouchers/${ID}/payments/${ID}/refunds`, refund],
      ["/petty", petty],
      ["/transfers", { from: "cash", to: "petty", amountPaise: 100 }],
    ])
      expect(
        (await send(ctx.app, "post", path, "admin", body, false)).status,
      ).toBe(400);
  });

  it("rejects bad amounts, future dates, bad ids, unknown authoriser and unknown account", async () => {
    const bad = (path, body) => send(ctx.app, "post", path, "admin", body);
    expect(
      (await bad("/vouchers", { ...voucher, amountPaise: 12.5 })).status,
    ).toBe(400);
    expect(
      (await bad("/vouchers", { ...voucher, amountPaise: -5 })).status,
    ).toBe(400);
    expect(
      (await bad("/vouchers", { ...voucher, date: "2999-01-01" })).status,
    ).toBe(422);
    expect(
      (await bad("/vouchers", { ...voucher, headId: "nope" })).status,
    ).toBe(400);
    expect(
      (
        await bad(`/vouchers/${ID}/payments`, {
          ...payment,
          authorisedBy: "Peon",
        })
      ).status,
    ).toBe(400);
    expect(
      (await bad("/transfers", { from: "vault", to: "cash", amountPaise: 100 }))
        .status,
    ).toBe(400);
    expect(ctx.moneyStore.createVoucher).not.toHaveBeenCalled();
  });

  it("a rule refusal from the store becomes a 422 with the field; replay returns 200", async () => {
    ctx.moneyStore.createPayment.mockRejectedValueOnce(
      new ExpenseRuleError(
        "INSUFFICIENT_BALANCE",
        "The bank balance is not enough.",
        "amountPaise",
      ),
    );
    const r = await send(
      ctx.app,
      "post",
      `/vouchers/${ID}/payments`,
      "admin",
      payment,
    );
    expect(r.status).toBe(422);
    expect(r.body.error).toMatchObject({
      code: "INSUFFICIENT_BALANCE",
      fields: { amountPaise: "The bank balance is not enough." },
    });
    ctx.moneyStore.createPetty.mockResolvedValueOnce({
      entry: { ...doc, seq: 1 },
      replay: true,
    });
    expect((await send(ctx.app, "post", "/petty", "admin", petty)).status).toBe(
      200,
    );
  });

  it("there is no approve or reject step any more (direct entry): both doors are gone", async () => {
    for (const who of ["admin", "accountant", "principal"])
      for (const act of ["approve", "reject"])
        expect(
          (
            await send(ctx.app, "post", `/vouchers/${ID}/${act}`, who, {
              reason: "x",
            })
          ).status,
          `${who} ${act}`,
        ).toBe(404);
  });

  it("an Accountant can make a voucher and the audit callback is passed", async () => {
    const r = await send(ctx.app, "post", "/vouchers", "accountant", voucher);
    expect(r.status).toBe(201);
    expect(ctx.moneyStore.createVoucher.mock.calls.at(-1)[0].audit).toBeTypeOf(
      "function",
    );
  });

  it("the Accountant cannot set the opening balance, set up banks or heads", async () => {
    for (const [method, path, body] of [
      ["post", "/banks", { name: "IDFC", openingPaise: 100000 }],
      ["post", "/expense-heads", { name: "Stationery" }],
    ])
      expect(
        (await send(ctx.app, method, path, "accountant", body)).status,
        path,
      ).toBe(403);
  });

  it("reversal doors are gone for everyone, including the Admin", async () => {
    for (const [method, path] of [
      ["post", "/expense-reversals"],
      ["get", "/expense-reversals"],
      ["post", `/expense-reversals/${ID}/approve`],
      ["post", `/petty/${ID}/reverse`],
      ["get", "/money/pending"],
    ])
      expect(
        (await send(ctx.app, method, path, "admin", { reason: "x" })).status,
        path,
      ).toBe(404);
  });

  it("only the Admin may change an amount; the Accountant gets 403, the Admin 200", async () => {
    const body = { amountPaise: 90000 };
    expect(
      (await send(ctx.app, "patch", `/vouchers/${ID}`, "accountant", body))
        .status,
    ).toBe(403);
    expect(
      (await send(ctx.app, "patch", `/vouchers/${ID}`, "admin", body)).status,
    ).toBe(200);
  });

  it("an edit with nothing in it, or with a field that may not change (head), is refused", async () => {
    for (const body of [{}, { headId: ID2 }, { status: "approved" }])
      expect(
        (await send(ctx.app, "patch", `/vouchers/${ID}`, "admin", body)).status,
      ).toBe(400);
  });
});

describe("staff payment vouchers (salary and advance)", () => {
  const staffVoucher = (staff, o = {}) => ({
    date: "2026-11-02",
    headId: ID2,
    particulars: "Staff payment",
    amountPaise: 1000000,
    staff,
    ...o,
  });
  it("an advance names the employee; the payee is the employee name", async () => {
    const ctx = build();
    const r = await send(
      ctx.app,
      "post",
      "/vouchers",
      "admin",
      staffVoucher({ employeeId: EMP, kind: "advance" }),
    );
    expect(r.status).toBe(201);
    const call = ctx.moneyStore.createVoucher.mock.calls[0][0];
    expect(call.input.payeeName).toBe("Sunita");
    expect(call.staff).toMatchObject({
      employeeId: EMP,
      empCode: "7",
      employeeName: "Sunita",
      kind: "advance",
    });
    expect(call.staff.month).toBeUndefined();
  });
  it("a salary voucher needs a finalised month", async () => {
    const ctx = build();
    const none = await send(
      ctx.app,
      "post",
      "/vouchers",
      "admin",
      staffVoucher({ employeeId: EMP, kind: "salary" }),
    );
    expect(none.status).toBe(422);
    expect(none.body.error.code).toBe("MONTH_REQUIRED");
    const open = await send(
      ctx.app,
      "post",
      "/vouchers",
      "admin",
      staffVoucher({ employeeId: EMP, kind: "salary", month: "2026-09" }),
    );
    expect(open.body.error.code).toBe("MONTH_NOT_FINAL");
    expect(ctx.moneyStore.createVoucher).not.toHaveBeenCalled();
  });
  it("a salary voucher cannot be more than the net pay still to be paid", async () => {
    const ctx = build();
    ctx.moneyStore.salaryVouchered.mockResolvedValue(new Map([[EMP, 2000000]]));
    const over = await send(
      ctx.app,
      "post",
      "/vouchers",
      "admin",
      staffVoucher(
        { employeeId: EMP, kind: "salary", month: "2026-10" },
        { amountPaise: 600000 },
      ),
    );
    expect(over.status).toBe(422);
    expect(over.body.error.code).toBe("OVER_NET_SALARY");
    const ok = await send(
      ctx.app,
      "post",
      "/vouchers",
      "admin",
      staffVoucher(
        { employeeId: EMP, kind: "salary", month: "2026-10" },
        { amountPaise: 500000 },
      ),
    );
    expect(ok.status).toBe(201);
    expect(ctx.moneyStore.createVoucher.mock.calls[0][0]).toMatchObject({
      staffLimitPaise: 2500000,
    });
  });
  it("an advance has no month; an unknown employee is refused", async () => {
    const ctx = build();
    const m = await send(
      ctx.app,
      "post",
      "/vouchers",
      "admin",
      staffVoucher({ employeeId: EMP, kind: "advance", month: "2026-10" }),
    );
    expect(m.body.error.code).toBe("MONTH_NOT_FOR_ADVANCE");
    const who = await send(
      ctx.app,
      "post",
      "/vouchers",
      "admin",
      staffVoucher({ employeeId: "f".repeat(24), kind: "advance" }),
    );
    expect(who.body.error.code).toBe("EMPLOYEE_NOT_FOUND");
  });
  it("an ordinary voucher still needs a payee", async () => {
    const ctx = build();
    const r = await send(ctx.app, "post", "/vouchers", "admin", {
      ...voucher,
      payeeName: "",
    });
    expect(r.status).toBe(422);
    expect(r.body.error.code).toBe("PAYEE_REQUIRED");
  });
  it("only the Admin makes them", async () => {
    const ctx = build();
    for (const who of ["principal", "cashier"])
      expect(
        (
          await send(
            ctx.app,
            "post",
            "/vouchers",
            who,
            staffVoucher({ employeeId: EMP, kind: "advance" }),
          )
        ).status,
      ).toBe(403);
  });
  it("the head list says which heads are staff-payment heads", async () => {
    const ctx = build();
    const r = await send(
      ctx.app,
      "get",
      "/expense-heads",
      "admin",
      null,
      false,
    );
    expect(r.body.heads.find((h) => h.name === "Salaries").staffPayment).toBe(
      true,
    );
    expect(r.body.heads.find((h) => h.name === "Stationery").staffPayment).toBe(
      false,
    );
  });
});
