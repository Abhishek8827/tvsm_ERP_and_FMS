import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ExpenseRuleError } from "@erp/shared";
import { LedgerEntry } from "../models/LedgerEntry.js";
import { makeMoneyStore } from "./moneyStore.js";
import { makeReceiptStore } from "./stores.js";

/**
 * Real-database tests of the money code: balances, vouchers, part payments, petty cash, transfers,
 * reversals. They need an in-memory MongoDB replica set (transactions). Where no
 * mongod can be downloaded they are skipped, loudly, like the receipt tests.
 */
let repl;
try {
  repl = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
} catch (err) {
  if (process.env.CI) throw err; // in CI a missing database must FAIL, never skip quietly
  console.warn(
    "[moneyStore.db.test] no mongod available, DB tests skipped:",
    err.message,
  );
}
const haveDb = repl !== undefined;
const store = makeMoneyStore();
const receipts = makeReceiptStore();
const FY = "2026-27";
const rs = (n) => n * 100;
const user = { id: "u1", name: "Admin" };
let n = 0;
const fresh = () => `t${(n += 1)}-${Date.now()}`; // every test gets its own tenant
const key = () => `key-${(n += 1)}-${Math.random().toString(36).slice(2)}`;

beforeAll(async () => {
  if (!repl) return;
  await mongoose.connect(repl.getUri(), { dbName: "test" });
  await mongoose.syncIndexes(); // unique indexes must exist before the first insert
}, 120_000);
afterAll(async () => {
  if (!repl) return;
  await mongoose.disconnect();
  await repl.stop();
});

const rule = async (p) => {
  try {
    await p;
  } catch (e) {
    return e instanceof ExpenseRuleError ? e.code : `other:${e.message}`;
  }
  return null;
};
async function setup(
  T,
  { cash = rs(100000), bank = rs(200000), petty = rs(1000) } = {},
) {
  const b = await store.createBank({
    tenantId: T,
    input: { name: "IDFC", openingPaise: bank },
    user,
  });
  if (cash)
    await store.setOpening({
      tenantId: T,
      account: "cash",
      amountPaise: cash,
      user,
    });
  if (petty)
    await store.setOpening({
      tenantId: T,
      account: "petty",
      amountPaise: petty,
      user,
    });
  const head = await store.createHead({ tenantId: T, name: "Repairs", user });
  return { bankId: String(b._id), headId: String(head._id) };
}
const voucherOf = (T, headId, amountPaise = rs(10000)) =>
  store.createVoucher({
    tenantId: T,
    fy: FY,
    input: {
      date: "2026-06-01",
      headId,
      payeeName: "Sharma",
      particulars: "Chairs",
      amountPaise,
    },
    idempotencyKey: key(),
    user,
  });
const approved = async (T, headId, amountPaise) => {
  // Direct entry: a new voucher is already approved, there is no second step.
  const { voucher } = await voucherOf(T, headId, amountPaise);
  return voucher;
};
const pay = (T, v, extra = {}) =>
  store.createPayment({
    tenantId: T,
    fy: FY,
    voucherId: v._id,
    input: {
      date: "2026-06-02",
      amountPaise: rs(4000),
      mode: "cash",
      authorisedBy: "President",
      ...extra,
    },
    idempotencyKey: key(),
    user,
  });
// Petty cash is filled only by paying a voucher under the locked "Petty Cash" head.
const topUpPetty = async (T, amountPaise) => {
  const head = (await store.listHeads(T)).find(
    (h) => h.nameLower === "petty cash",
  );
  const v = await approved(T, String(head._id), amountPaise);
  return pay(T, v, { amountPaise });
};

describe.skipIf(!haveDb)("money store on a real database", () => {
  it("voucher numbers are gap-free and per financial year; a refused voucher uses no number", async () => {
    const T = fresh();
    const { headId } = await setup(T);
    const a = await voucherOf(T, headId);
    expect(await rule(voucherOf(T, headId, rs(100)))).toBe("USE_PETTY_CASH");
    const b = await voucherOf(T, headId);
    expect(a.voucher.number).toBe("EXP-FY2026-27/0001");
    expect(b.voucher.number).toBe("EXP-FY2026-27/0002");
  });

  it("the same Idempotency-Key never makes a second voucher / payment / petty entry / transfer", async () => {
    const T = fresh();
    const { headId, bankId } = await setup(T);
    const k = key();
    const input = {
      date: "2026-06-01",
      headId,
      payeeName: "Sharma",
      particulars: "Chairs",
      amountPaise: rs(900),
    };
    const one = await store.createVoucher({
      tenantId: T,
      fy: FY,
      input,
      idempotencyKey: k,
      user,
    });
    const two = await store.createVoucher({
      tenantId: T,
      fy: FY,
      input,
      idempotencyKey: k,
      user,
    });
    expect(two.replay).toBe(true);
    expect(String(two.voucher._id)).toBe(String(one.voucher._id));
    const t1 = {
      tenantId: T,
      from: "cash",
      to: `bank:${bankId}`,
      amountPaise: rs(500),
      idempotencyKey: k + "t",
      user,
    };
    await store.createTransfer(t1);
    expect((await store.createTransfer(t1)).replay).toBe(true);
    expect((await store.overview(T)).banks[0].balancePaise).toBe(rs(200500));
  });

  it('petty cash entries have their own serial numbers (no voucher number), are refused when petty is empty, and a "Petty Cash" voucher fills it', async () => {
    const T = fresh();
    await setup(T, { petty: rs(600) });
    const entry = (amountPaise) =>
      store.createPetty({
        tenantId: T,
        fy: FY,
        input: {
          date: "2026-06-03",
          payeeName: "Tea stall",
          particulars: "Tea",
          amountPaise,
        },
        idempotencyKey: key(),
        user,
      });
    const a = await entry(rs(400));
    const b = await entry(rs(150));
    expect([a.entry.seq, b.entry.seq]).toEqual([1, 2]);
    expect(a.entry.number).toBeUndefined(); // petty cash has NO voucher number
    expect(await rule(entry(rs(300)))).toBe("PETTY_EMPTY");
    await topUpPetty(T, rs(2000));
    expect((await entry(rs(300))).entry.seq).toBe(3);
    const s = await store.pettySummary(T);
    expect(s.balancePaise).toBe(rs(600 - 400 - 150 + 2000 - 300));
    expect(s.last.length).toBeLessThanOrEqual(5);
  });

  it("a transfer moves money between accounts and is not income or expense", async () => {
    const T = fresh();
    const { bankId } = await setup(T, {
      cash: rs(10000),
      bank: rs(0),
      petty: 0,
    });
    await store.createTransfer({
      tenantId: T,
      from: "cash",
      to: `bank:${bankId}`,
      amountPaise: rs(6000),
      idempotencyKey: key(),
      user,
    });
    const o = await store.overview(T);
    expect(o.cashPaise).toBe(rs(4000));
    expect(o.banks[0].balancePaise).toBe(rs(6000));
    expect(o.cashPaise + o.banks[0].balancePaise).toBe(rs(10000));
    expect(
      await rule(
        store.createTransfer({
          tenantId: T,
          from: "cash",
          to: `bank:${bankId}`,
          amountPaise: rs(9999),
          idempotencyKey: key(),
          user,
        }),
      ),
    ).toBe("INSUFFICIENT_BALANCE");
  });

  it("the transfers list can be filtered by account and by date", async () => {
    const T = fresh();
    const { bankId } = await setup(T, {
      cash: rs(10000),
      bank: rs(1000),
      petty: 0,
    });
    const mk = (from, to, amount) =>
      store.createTransfer({ tenantId: T, from, to, amountPaise: rs(amount), idempotencyKey: key(), user }); // prettier-ignore
    await mk("cash", `bank:${bankId}`, 3000);
    await mk(`bank:${bankId}`, "cash", 500);
    const page = { tenantId: T, page: 1, pageSize: 25 };
    expect((await store.listTransfers(page)).total).toBe(2);
    expect(
      (await store.listTransfers({ ...page, account: "cash" })).total,
    ).toBe(2);
    expect(
      (await store.listTransfers({ ...page, account: `bank:${bankId}` })).total,
    ).toBe(2);
    expect(
      (await store.listTransfers({ ...page, from: "2999-01-01" })).total,
    ).toBe(0);
  });

  it('petty cash cannot be a transfer target any more; the "Petty Cash" head is made by the system and locked', async () => {
    const T = fresh();
    await setup(T, { cash: rs(10000), bank: 0, petty: 0 });
    expect(
      await rule(
        store.createTransfer({ tenantId: T, from: 'cash', to: 'petty', amountPaise: rs(500), idempotencyKey: key(), user }), // prettier-ignore
      ),
    ).toBe("PETTY_NOT_TRANSFER");
    const heads = await store.listHeads(T);
    const petty = heads.find((h) => h.nameLower === "petty cash");
    expect(petty).toMatchObject({
      name: "Petty Cash",
      system: true,
      active: true,
    });
    expect(heads.filter((h) => h.nameLower === "petty cash")).toHaveLength(1); // listing twice does not duplicate
    expect(
      (await store.listHeads(T)).filter((h) => h.nameLower === "petty cash"),
    ).toHaveLength(1);
    expect(
      await rule(store.createHead({ tenantId: T, name: " PETTY cash ", user })),
    ).toBe("HEAD_EXISTS");
    expect(await rule(store.updateHead({ tenantId: T, id: petty._id, patch: { active: false } }))).toBe('HEAD_LOCKED'); // prettier-ignore
    // a system head can be renamed (found by its system key, not its name) but not deleted
    const renamed = await store.updateHead({ tenantId: T, id: petty._id, patch: { name: 'Petty Fund' } }); // prettier-ignore
    expect(renamed.name).toBe("Petty Fund");
    expect(await rule(store.deleteHead({ tenantId: T, id: petty._id }))).toBe(
      "HEAD_LOCKED",
    );
    const again = await store.listHeads(T);
    expect(again.filter((h) => h.systemKey === "petty")).toHaveLength(1); // no second "Petty Cash" appears
    expect(again.some((h) => h.nameLower === "petty cash")).toBe(false);
  });

  it("renaming an expense head renames it on its vouchers and payments too; the old name is gone", async () => {
    const T = fresh();
    const { headId } = await setup(T, { cash: rs(100000), bank: 0, petty: 0 }); // setup() already makes the "Repairs" head
    const v = await approved(T, headId, rs(2000));
    await pay(T, v, { amountPaise: rs(2000) });
    const saved = await store.updateHead({ tenantId: T, id: headId, patch: { name: 'Repairs & Upkeep' } }); // prettier-ignore
    expect(saved.name).toBe("Repairs & Upkeep");
    const vouchers = await store.listVouchers({
      tenantId: T,
      page: 1,
      pageSize: 5,
    });
    expect(vouchers.rows[0].headName).toBe("Repairs & Upkeep");
    const payments = await store.listPayments({
      tenantId: T,
      page: 1,
      pageSize: 5,
    });
    expect(payments.rows[0].headName).toBe("Repairs & Upkeep");
    expect(await rule(store.createHead({ tenantId: T, name: 'repairs & upkeep', user }))).toBe('HEAD_EXISTS'); // prettier-ignore
  });

  it("TRANSPORT SERVICES is a locked system head; an unused head can be deleted, a used one cannot", async () => {
    const T = fresh();
    const { headId } = await setup(T, { cash: rs(100000), bank: 0, petty: 0 }); // "Repairs", used below
    const heads = await store.listHeads(T);
    const transport = heads.find((h) => h.name === "TRANSPORT SERVICES");
    expect(transport).toMatchObject({ system: true, active: true });
    expect(await rule(store.createHead({ tenantId: T, name: ' transport services ', user }))).toBe('HEAD_EXISTS'); // prettier-ignore
    expect(await rule(store.updateHead({ tenantId: T, id: transport._id, patch: { active: false } }))).toBe('HEAD_LOCKED'); // prettier-ignore
    expect((await store.updateHead({ tenantId: T, id: transport._id, patch: { name: 'Bus' } })).name).toBe('Bus'); // prettier-ignore
    expect(
      await rule(store.deleteHead({ tenantId: T, id: transport._id })),
    ).toBe("HEAD_LOCKED");
    const unused = await store.createHead({ tenantId: T, name: "Tea", user });
    expect(
      (await store.deleteHead({ tenantId: T, id: unused._id }))?.name,
    ).toBe("Tea");
    expect((await store.listHeads(T)).some((h) => h.name === "Tea")).toBe(
      false,
    );
    const v = await approved(T, headId, rs(2000));
    expect(v).toBeTruthy();
    expect(await rule(store.deleteHead({ tenantId: T, id: headId }))).toBe(
      "HEAD_IN_USE",
    );
  });

  it('paying a voucher under "Petty Cash" is an expense for the school and fills the petty fund', async () => {
    const T = fresh();
    await setup(T, { cash: rs(10000), bank: 0, petty: 0 });
    const before = await store.overview(T);
    expect([before.cashPaise, before.pettyPaise]).toEqual([rs(10000), 0]);
    await topUpPetty(T, rs(2000));
    const after = await store.overview(T);
    expect(after.cashPaise).toBe(rs(8000)); // left the school cash (an expense) ...
    expect(after.pettyPaise).toBe(rs(2000)); // ... and landed in petty
    // The Petty page can spend it.
    await store.createPetty({
      tenantId: T,
      fy: FY,
      input: { date: '2026-06-03', payeeName: 'Tea stall', particulars: 'Tea', amountPaise: rs(300) },
      idempotencyKey: key(),
      user,
    }); // prettier-ignore
    const end = await store.overview(T);
    expect(end.cashPaise).toBe(rs(8000));
    expect(end.pettyPaise).toBe(rs(2000) - rs(300));
  });

  it("fee receipts add to cash / the chosen bank, and a cancelled receipt stops counting", async () => {
    const T = fresh();
    const { bankId } = await setup(T, { cash: 0, bank: 0, petty: 0 });
    const mk = (mode, bank) =>
      receipts.issue({
        tenantId: T,
        studentId: new mongoose.Types.ObjectId(),
        fy: FY,
        kind: "school",
        idempotencyKey: key(),
        build: async () => ({
          lines: [{ head: "tuition", amountPaise: rs(1000) }],
          totalPaise: rs(1000),
          dueAfterPaise: 0,
          mode,
          bankId: bank,
          cashierId: "c",
          student: { admissionNo: "1", name: "A" },
        }),
      });
    await mk("cash");
    const upi = await mk("upi", bankId);
    expect(await store.overview(T)).toMatchObject({ cashPaise: rs(1000) });
    expect((await store.overview(T)).banks[0].balancePaise).toBe(rs(1000));
    await receipts.cancelDirect({
      tenantId: T,
      receipt: upi.receipt,
      reason: "wrong",
      user,
    });
    expect((await store.overview(T)).banks[0].balancePaise).toBe(0);
  });

  it("a voucher's details can be fixed; the amount only while nothing is paid or adjusted; a staff voucher keeps payee and amount", async () => {
    const T = fresh();
    const { headId } = await setup(T, { cash: rs(9000) });
    const { voucher } = await voucherOf(T, headId, rs(2000));
    const fixed = await store.updateVoucher({
      tenantId: T,
      id: voucher._id,
      patch: { payeeName: "Sharma Traders", amountPaise: rs(2500) },
    });
    expect(fixed.changed.sort()).toEqual(["amountPaise", "payeeName"]);
    expect(fixed.voucher.amountPaise).toBe(rs(2500));
    expect(fixed.voucher.number).toBe(voucher.number); // the number never moves
    // A change that is not a change touches nothing.
    expect(
      (await store.updateVoucher({ tenantId: T, id: voucher._id, patch: { payeeName: "Sharma Traders" } })).changed, // prettier-ignore
    ).toEqual([]);
    // Under Rs 500 is still refused.
    expect(
      await rule(store.updateVoucher({ tenantId: T, id: voucher._id, patch: { amountPaise: rs(100) } })), // prettier-ignore
    ).toBe("USE_PETTY_CASH");
    // After a payment the amount is locked, the other details are not.
    await pay(T, fixed.voucher, { amountPaise: rs(1000) });
    expect(
      await rule(store.updateVoucher({ tenantId: T, id: voucher._id, patch: { amountPaise: rs(3000) } })), // prettier-ignore
    ).toBe("AMOUNT_LOCKED");
    const again = await store.updateVoucher({
      tenantId: T,
      id: voucher._id,
      patch: { particulars: "Chairs and tables" },
    });
    expect(again.voucher.particulars).toBe("Chairs and tables");
    // A voucher of another school is not found.
    expect(
      await store.updateVoucher({ tenantId: fresh(), id: voucher._id, patch: { particulars: "Other school" } }), // prettier-ignore
    ).toBeNull();
  });

  it("a refund received puts the money back, lowers paid, can be repeated up to the payment, and never passes it", async () => {
    const T = fresh();
    const { headId } = await setup(T, { cash: rs(9000) });
    const { voucher } = await voucherOf(T, headId, rs(4000));
    const { payment } = await pay(T, voucher); // Rs 4000 from cash
    const refund = (extra, k = key()) =>
      store.createRefund({
        tenantId: T,
        fy: FY,
        voucherId: voucher._id,
        paymentId: payment._id,
        input: {
          date: "2026-06-03",
          amountPaise: rs(1000),
          mode: "cash",
          reason: "Paid twice",
          ...extra,
        },
        idempotencyKey: k,
        user,
      });
    const cashBefore = (await store.overview(T)).cashPaise;
    const first = await refund({});
    expect(first.refund.seq).toBe(1);
    expect((await store.overview(T)).cashPaise).toBe(cashBefore + rs(1000));
    const v = await store.getVoucher(T, voucher._id);
    expect(v.paidPaise).toBe(rs(3000));
    expect(v.balanceDuePaise).toBe(rs(1000));
    expect(v.refunds).toHaveLength(1);
    // The same key again changes nothing (replay).
    const k = key();
    const a = await refund({ amountPaise: rs(500) }, k);
    const b = await refund({ amountPaise: rs(500) }, k);
    expect(b.replay).toBe(true);
    expect(String(b.refund._id)).toBe(String(a.refund._id));
    expect((await store.overview(T)).cashPaise).toBe(cashBefore + rs(1500));
    // More than what is left (4000 - 1500 = 2500) is refused and moves no money.
    expect(await rule(refund({ amountPaise: rs(2501) }))).toBe("OVER_REFUND");
    expect((await store.overview(T)).cashPaise).toBe(cashBefore + rs(1500));
    // Two refunds at the same moment can never pass the payment: only one of them wins.
    const race = await Promise.allSettled([
      refund({ amountPaise: rs(2000) }),
      refund({ amountPaise: rs(2000) }),
    ]);
    expect(race.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const end = await store.getVoucher(T, voucher._id);
    expect(end.payments[0].refundedPaise).toBe(rs(3500));
    expect(end.paidPaise).toBe(rs(500));
    expect((await store.overview(T)).cashPaise).toBe(cashBefore + rs(3500));
    // The lists and head summary show the same net figure.
    const listed = (await store.listVouchers({ tenantId: T, page: 1, pageSize: 10 })).rows[0]; // prettier-ignore
    expect(listed.paidPaise).toBe(rs(500));
    expect((await store.headSummary(T))[0].paidPaise).toBe(rs(500));
  });

  it("a refund can go into a bank account; a wrong bank, another school's payment, and a dead payment are refused", async () => {
    const T = fresh();
    const { headId, bankId } = await setup(T, { cash: rs(9000) });
    const { voucher } = await voucherOf(T, headId, rs(4000));
    const { payment } = await pay(T, voucher);
    const input = { date: "2026-06-03", amountPaise: rs(1000), mode: "bank", bankId, reason: "Returned" }; // prettier-ignore
    const base = { tenantId: T, fy: FY, voucherId: voucher._id, paymentId: payment._id, user }; // prettier-ignore
    const bankBefore = (await store.overview(T)).banks[0].balancePaise;
    await store.createRefund({ ...base, input, idempotencyKey: key() });
    expect((await store.overview(T)).banks[0].balancePaise).toBe(bankBefore + rs(1000)); // prettier-ignore
    expect(
      await rule(store.createRefund({ ...base, input: { ...input, bankId: String(new mongoose.Types.ObjectId()) }, idempotencyKey: key() })), // prettier-ignore
    ).toBe("BANK_NOT_FOUND");
    expect(
      await store.createRefund({ ...base, tenantId: fresh(), input, idempotencyKey: key() }), // prettier-ignore
    ).toBeNull();
  });

  it("a failing audit rolls a refund back completely", async () => {
    const T = fresh();
    const { headId } = await setup(T, { cash: rs(9000) });
    const { voucher } = await voucherOf(T, headId, rs(4000));
    const { payment } = await pay(T, voucher);
    const cash = (await store.overview(T)).cashPaise;
    await expect(
      store.createRefund({
        tenantId: T,
        fy: FY,
        voucherId: voucher._id,
        paymentId: payment._id,
        input: { date: "2026-06-03", amountPaise: rs(1000), mode: "cash", reason: "Returned" }, // prettier-ignore
        idempotencyKey: key(),
        user,
        audit: async () => {
          throw new Error("audit down");
        },
      }),
    ).rejects.toThrow("audit down");
    expect((await store.overview(T)).cashPaise).toBe(cash);
    const v = await store.getVoucher(T, voucher._id);
    expect(v.payments[0].refundedPaise ?? 0).toBe(0);
    expect(v.refunds).toHaveLength(0);
  });

  it("a failing audit rolls a voucher edit back", async () => {
    const T = fresh();
    const { headId } = await setup(T);
    const { voucher } = await voucherOf(T, headId, rs(2000));
    await expect(
      store.updateVoucher({
        tenantId: T,
        id: voucher._id,
        patch: { particulars: "Changed" },
        audit: async () => {
          throw new Error("audit down");
        },
      }),
    ).rejects.toThrow("audit down");
    const after = await store.getVoucher(T, voucher._id);
    expect(after.particulars).toBe(voucher.particulars);
  });

  it("a new voucher goes straight into the books: approved at once, by the person who made it, and payable", async () => {
    const T = fresh();
    const { headId } = await setup(T);
    const { voucher } = await voucherOf(T, headId);
    expect(voucher.status).toBe("approved");
    expect(voucher.decidedByName).toBe(user.name);
    expect(String(voucher.decidedBy)).toBe(String(user.id));
    expect(voucher.decidedAt).toBeInstanceOf(Date);
    const paid = await pay(T, voucher);
    expect(paid.payment.amountPaise).toBe(rs(4000));
  });

  it("the opening balance can be set only once; the ledger cannot be edited or deleted", async () => {
    const T = fresh();
    await setup(T);
    expect(
      await rule(
        store.setOpening({
          tenantId: T,
          account: "cash",
          amountPaise: rs(1),
          user,
        }),
      ),
    ).toBe("OPENING_EXISTS");
    await expect(
      LedgerEntry.updateOne({ tenantId: T }, { $set: { amountPaise: 1 } }),
    ).rejects.toThrow(/immutable/);
    await expect(LedgerEntry.deleteMany({ tenantId: T })).rejects.toThrow(
      /immutable/,
    );
  });

  it("a failing audit rolls the payment back (nothing is saved)", async () => {
    const T = fresh();
    const { headId } = await setup(T, { cash: rs(5000) });
    const v = await approved(T, headId, rs(2000));
    await expect(
      store.createPayment({
        tenantId: T,
        fy: FY,
        voucherId: v._id,
        input: {
          date: "2026-06-02",
          amountPaise: rs(1000),
          mode: "cash",
          authorisedBy: "President",
        },
        idempotencyKey: key(),
        user,
        audit: async () => {
          throw new Error("audit down");
        },
      }),
    ).rejects.toThrow("audit down");
    expect((await store.overview(T)).cashPaise).toBe(rs(5000));
    expect((await store.getVoucher(T, v._id)).payments).toHaveLength(0);
  });
});
