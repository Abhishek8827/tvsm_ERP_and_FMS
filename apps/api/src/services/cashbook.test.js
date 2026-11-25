import { describe, expect, it } from 'vitest';
import { buildCashbook } from './cashbook.js';

const BANK = 'b'.repeat(24);
const OLD = 'c'.repeat(24);
const base = (o = {}) => ({
  date: '2026-11-03',
  receipts: [],
  ledgerDay: [],
  opening: {},
  payments: [],
  banks: [{ _id: BANK, name: 'SBI' }],
  settings: null,
  ...o,
});
const pay = {
  _id: 'p1',
  headName: 'Repairs',
  payeeName: 'Raju',
  voucherNumber: 'EXP-1',
};

describe('cashbook account identity', () => {
  it('a bank expense and its reversal both reconcile: closing = opening + receipts + other - expenses', () => {
    const c = buildCashbook(
      base({
        opening: { cash: 10000, [`bank:${BANK}`]: 50000 },
        payments: [pay],
        ledgerDay: [
          {
            _id: 'l1',
            type: 'expense_payment',
            refId: 'p1',
            account: `bank:${BANK}`,
            amountPaise: -20000,
          },
          {
            _id: 'l2',
            type: 'payment_reversal',
            refId: 'p1',
            account: `bank:${BANK}`,
            amountPaise: 5000,
          },
          {
            _id: 'l3',
            type: 'expense_payment',
            refId: 'p1',
            account: 'cash',
            amountPaise: -3000,
          },
        ],
      }),
    );
    const b = c.online.banks.find((x) => x.id === BANK);
    // ledger: a payment is negative, a reversal positive; the report shows money spent as positive
    expect(b.expensePaise).toBe(15000);
    expect(b.closingPaise).toBe(35000);
    expect(c.cash.closingPaise).toBe(7000);
    for (const blk of [c.cash, b])
      expect(blk.closingPaise).toBe(
        blk.openingPaise +
          blk.receiptsPaise +
          blk.otherPaise -
          blk.expensePaise,
      );
    expect(c.expenses.rows.find((r) => r.reversal).reversal).toBe(true);
  });

  it("a switched-off bank that still has money shows up; an unknown bank id is named 'Bank'", () => {
    const c = buildCashbook(
      base({ banks: [], opening: { [`bank:${OLD}`]: 700 } }),
    );
    expect(c.online.banks).toEqual([
      expect.objectContaining({
        id: OLD,
        name: 'Bank',
        openingPaise: 700,
        closingPaise: 700,
      }),
    ]);
  });

  it('two banks with the same name stay separate (they are told apart by id)', () => {
    const c = buildCashbook(
      base({
        banks: [
          { _id: BANK, name: 'SBI' },
          { _id: OLD, name: 'SBI' },
        ],
        opening: { [`bank:${BANK}`]: 1, [`bank:${OLD}`]: 2 },
      }),
    );
    expect(c.online.banks.map((b) => b.openingPaise).sort()).toEqual([1, 2]);
  });

  it('transport head matches whatever the case or spacing', () => {
    const c = buildCashbook(
      base({
        settings: {
          transportStartDate: '2026-11-03',
          transportOpeningPaise: 1000,
        },
        payments: [{ ...pay, headName: '  transport services ' }],
        ledgerDay: [
          {
            _id: 'l1',
            type: 'expense_payment',
            refId: 'p1',
            account: 'cash',
            amountPaise: -400,
          },
        ],
      }),
    );
    expect(c.transport.expensePaise).toBe(400);
    expect(c.transport.closingPaise).toBe(600);
  });

  it('transport opening: setting on the start date, carried balance after, nothing before', () => {
    const s = { transportStartDate: '2026-11-03', transportOpeningPaise: 900 };
    expect(buildCashbook(base({ settings: s })).transport.openingPaise).toBe(
      900,
    );
    expect(
      buildCashbook(
        base({ settings: s, date: '2026-11-04', transportBefore: 1200 }),
      ).transport.openingPaise,
    ).toBe(1200);
    expect(
      buildCashbook(base({ settings: s, date: '2026-11-02' })).transport
        .started,
    ).toBe(false);
  });

  it('receipt rows carry the student id as text, or null when there is none', () => {
    const mk = (id, studentId) => ({
      _id: id,
      kind: 'school',
      number: id,
      mode: 'cash',
      totalPaise: 100,
      studentId,
    });
    const c = buildCashbook(
      base({
        receipts: [
          mk('r1', { toString: () => 's1' }),
          mk('r2', undefined),
          mk('r3', null),
        ],
      }),
    );
    expect(c.school.rows.map((r) => r.studentId)).toEqual(['s1', null, null]);
  });
});
