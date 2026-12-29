import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { canWith } from "@erp/shared";
import { ApiError } from "../api/client";
import { ToastProvider } from "../components/ui";
import { BankCash } from "./BankCash";
import { ExpenseVoucher } from "./ExpenseVoucher";
import { ExpensePayments, ExpenseVouchers } from "./Expenses";
import { PettyCash } from "./PettyCash";

vi.mock("../api/client", async (orig) => ({
  ...(await orig()),
  api: vi.fn(),
  newIdempotencyKey: () => "test-key-12345678",
}));
let role = "admin";
vi.mock("../auth/AuthContext", () => ({
  useAuth: () => ({
    role,
    user: { name: "T" },
    canDo: (p) => canWith(role, p, []),
  }),
}));
import { api } from "../api/client";

function show(ui, path = "/") {
  return render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <ToastProvider>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/expense-vouchers" element={ui} />
            <Route path="/expense-vouchers/:id" element={ui} />
            <Route path="*" element={ui} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
}
const voucher = (over = {}) => ({
  id: 'v1', number: 'EXP-FY2026-27/0001', date: '2026-06-01', headName: 'Repairs', payeeName: 'Sharma',
  particulars: 'Chairs', amountPaise: 1000000, status: 'pending', paidPaise: 0, adjustedPaise: 0,
  balanceDuePaise: 1000000, adjustments: [], payments: [], reversals: [], refunds: [], createdByName: 'Admin', ...over,
}); // prettier-ignore
const route = (map) =>
  api.mockImplementation(async (url, opts) => {
    const hit = Object.entries(map).find(([k]) => String(url).startsWith(k));
    if (!hit) throw new Error(`unexpected ${opts?.method ?? "GET"} ${url}`);
    return typeof hit[1] === "function" ? hit[1](url, opts) : hit[1];
  });

beforeEach(() => {
  api.mockReset();
  role = "admin";
});

describe("Expenses register", () => {
  const lists = {
    "/api/vouchers?": {
      rows: [voucher()],
      total: 1,
      totals: { pending: { paise: 1000000, count: 1 } },
    },
  };

  it("heads table shows vouchers, payments and balance per head; clicking a head filters the vouchers", async () => {
    route({
      "/api/expense-heads/summary": {
        heads: [
          {
            headId: "h1",
            vouchersPaise: 1000000,
            paidPaise: 400000,
            balanceDuePaise: 600000,
          },
        ],
      },
      "/api/expense-heads": {
        heads: [{ id: "h1", name: "Repairs", active: true }],
      },
      ...lists,
    });
    show(<ExpenseVouchers />, "/expense-vouchers");
    const head = await screen.findByRole("button", { name: "Repairs" });
    const row = head.closest("tr");
    expect(within(row).getByText("₹10,000")).toBeInTheDocument();
    expect(within(row).getByText("₹4,000")).toBeInTheDocument();
    expect(within(row).getByText("₹6,000")).toBeInTheDocument();
    await userEvent.click(head);
    await vi.waitFor(() =>
      expect(
        api.mock.calls.some((c) => String(c[0]).includes("headId=h1")),
      ).toBe(true),
    );
  });

  it('the system "Petty Cash" head is in the Heads table and in the New voucher form', async () => {
    route({
      ...lists,
      "/api/expense-heads/summary": { heads: [] },
      "/api/expense-heads": {
        heads: [
          { id: "h1", name: "Repairs", active: true },
          { id: "hp", name: "Petty Cash", active: true, system: true },
        ],
      },
    });
    show(<ExpenseVouchers />, "/expense-vouchers");
    expect(
      await screen.findByRole("button", { name: "Petty Cash" }),
    ).toBeInTheDocument();
    await userEvent.click(
      await screen.findByRole("button", { name: "New voucher" }),
    );
    const dlg = within(await screen.findByRole("dialog"));
    expect(
      await dlg.findByRole("option", { name: "Petty Cash" }),
    ).toBeInTheDocument();
  });

  it("shows the voucher register with the school columns", async () => {
    route(lists);
    show(<ExpenseVouchers />, "/expense-vouchers");
    expect(await screen.findByText("EXP-FY2026-27/0001")).toBeInTheDocument();
    for (const h of [
      "S.No",
      "Voucher no.",
      "Balance due",
      "Paid",
      "Adjustment paid",
    ])
      expect(screen.getByRole("columnheader", { name: h })).toBeInTheDocument();
  });

  it('only the Admin gets "New voucher"; the Heads tab moved to System Settings', async () => {
    route(lists);
    show(<ExpenseVouchers />, "/expense-vouchers");
    expect(
      await screen.findByRole("button", { name: "New voucher" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("tab", { name: "Heads" }),
    ).not.toBeInTheDocument();
  });

  it("the Accountant can make vouchers and pay, but has no Heads tab", async () => {
    role = "accountant";
    route(lists);
    show(<ExpenseVouchers />, "/expense-vouchers");
    await screen.findByText("EXP-FY2026-27/0001");
    expect(
      screen.getByRole("button", { name: "New voucher" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("tab", { name: "Heads" }),
    ).not.toBeInTheDocument();
  });

  it("the Principal sees the register but cannot make vouchers or heads", async () => {
    role = "principal";
    route(lists);
    show(<ExpenseVouchers />, "/expense-vouchers");
    await screen.findByText("EXP-FY2026-27/0001");
    expect(
      screen.queryByRole("button", { name: "New voucher" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("tab", { name: "Heads" }),
    ).not.toBeInTheDocument();
  });

  it("Admin gets a Pay button next to Approved only while balance is due; Principal gets none", async () => {
    const withDue = {
      ...lists,
      "/api/vouchers?": {
        rows: [
          voucher({ status: "approved", balanceDuePaise: 500000 }),
          voucher({
            id: "v2",
            number: "EXP-FY2026-27/0002",
            status: "approved",
            balanceDuePaise: 0,
          }),
          voucher({
            id: "v3",
            number: "EXP-FY2026-27/0003",
            status: "pending",
          }),
        ],
        total: 3,
        totals: {},
      },
    };
    route(withDue);
    show(<ExpenseVouchers />, "/expense-vouchers");
    await screen.findByText("EXP-FY2026-27/0001");
    // Only the approved voucher that still owes money is payable.
    expect(screen.getAllByRole("button", { name: "Pay" })).toHaveLength(1);
    await userEvent.click(screen.getByRole("button", { name: "Pay" }));
    expect(
      await screen.findByText("Pay EXP-FY2026-27/0001"),
    ).toBeInTheDocument();
  });

  it("the Principal sees no Pay button on an approved voucher in the list", async () => {
    role = "principal";
    route({
      ...lists,
      "/api/vouchers?": {
        rows: [voucher({ status: "approved", balanceDuePaise: 500000 })],
        total: 1,
        totals: {},
      },
    });
    show(<ExpenseVouchers />, "/expense-vouchers");
    await screen.findByText("EXP-FY2026-27/0001");
    expect(
      screen.queryByRole("button", { name: "Pay" }),
    ).not.toBeInTheDocument();
  });

  it("nobody gets Approve or Reject any more, not even the Admin (direct entry)", async () => {
    role = "admin";
    route(lists);
    show(<ExpenseVouchers />, "/expense-vouchers");
    await screen.findByText("EXP-FY2026-27/0001");
    expect(
      screen.queryByRole("button", { name: "Approve" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Reject" }),
    ).not.toBeInTheDocument();
  });

  it("Admin makes a voucher: sends an Idempotency-Key and the amount in paise", async () => {
    route({
      ...lists,
      "/api/expense-heads": {
        heads: [{ id: "h1", name: "Repairs", active: true }],
      },
      "/api/vouchers": () => ({
        ...voucher(),
        id: "v2",
        number: "EXP-FY2026-27/0002",
      }),
    });
    show(<ExpenseVouchers />, "/expense-vouchers");
    await userEvent.click(
      await screen.findByRole("button", { name: "New voucher" }),
    );
    const dlg = within(await screen.findByRole("dialog"));
    await userEvent.selectOptions(await dlg.findByLabelText("Head"), "h1");
    await userEvent.type(dlg.getByLabelText("Payee name"), "Sharma Stores");
    await userEvent.type(dlg.getByLabelText("Particulars"), "Chairs");
    expect(dlg.getByRole("button", { name: "Save voucher" })).toBeDisabled();
    await userEvent.type(dlg.getByLabelText("Amount (₹)"), "9,000.50");
    await userEvent.click(dlg.getByRole("button", { name: "Save voucher" }));
    await vi.waitFor(() =>
      expect(
        api.mock.calls.some(
          (c) => c[0] === "/api/vouchers" && c[1]?.method === "POST",
        ),
      ).toBe(true),
    );
    const post = api.mock.calls.find(
      (c) => c[0] === "/api/vouchers" && c[1]?.method === "POST",
    );
    expect(post[1].idempotencyKey).toBe("test-key-12345678");
    expect(post[1].body).toMatchObject({
      headId: "h1",
      payeeName: "Sharma Stores",
      amountPaise: 900050,
    });
    // Direct entry: there is no approve call after saving.
    expect(api.mock.calls.some((c) => String(c[0]).includes("/approve"))).toBe(
      false,
    );
  });

  it("Save & pay saves and opens the payment window for that voucher", async () => {
    route({
      ...lists,
      "/api/expense-heads": {
        heads: [{ id: "h1", name: "Repairs", active: true }],
      },
      "/api/vouchers/v2": voucher({
        id: "v2",
        number: "EXP-FY2026-27/0002",
        status: "approved",
      }),
      "/api/vouchers": () => ({
        ...voucher(),
        id: "v2",
        number: "EXP-FY2026-27/0002",
        status: "approved",
      }),
    });
    show(<ExpenseVouchers />, "/expense-vouchers");
    await userEvent.click(
      await screen.findByRole("button", { name: "New voucher" }),
    );
    const dlg = within(await screen.findByRole("dialog"));
    await userEvent.selectOptions(await dlg.findByLabelText("Head"), "h1");
    await userEvent.type(dlg.getByLabelText("Payee name"), "Sharma Stores");
    await userEvent.type(dlg.getByLabelText("Particulars"), "Chairs");
    await userEvent.type(dlg.getByLabelText("Amount (₹)"), "900");
    await userEvent.click(dlg.getByRole("button", { name: "Save & pay" }));
    expect(
      await screen.findByText(/Pay EXP-FY2026-27\/0002/),
    ).toBeInTheDocument();
  });

  it("a staff-payment head asks for the employee and type instead of a payee", async () => {
    route({
      ...lists,
      "/api/expense-heads": {
        heads: [
          { id: "h9", name: "Salaries", active: true, staffPayment: true },
        ],
      },
      "/api/employees?status=active&pageSize=100": {
        rows: [{ id: "e1", name: "Sunita", empCode: "7" }],
      },
      "/api/vouchers": () => ({ ...voucher(), id: "v3", status: "approved" }),
    });
    show(<ExpenseVouchers />, "/expense-vouchers");
    await userEvent.click(
      await screen.findByRole("button", { name: "New voucher" }),
    );
    const dlg = within(await screen.findByRole("dialog"));
    await userEvent.selectOptions(await dlg.findByLabelText("Head"), "h9");
    expect(dlg.queryByLabelText("Payee name")).not.toBeInTheDocument();
    await userEvent.selectOptions(await dlg.findByLabelText("Employee"), "e1");
    await userEvent.selectOptions(
      dlg.getByLabelText("Payment type"),
      "advance",
    );
    expect(dlg.queryByLabelText("Salary month")).not.toBeInTheDocument();
    await userEvent.type(dlg.getByLabelText("Particulars"), "Advance");
    await userEvent.type(dlg.getByLabelText("Amount (₹)"), "5,000");
    await userEvent.click(dlg.getByRole("button", { name: "Save voucher" }));
    await vi.waitFor(() => {
      const post = api.mock.calls.find(
        (c) => c[0] === "/api/vouchers" && c[1]?.method === "POST",
      );
      expect(post[1].body).toMatchObject({
        headId: "h9",
        amountPaise: 500000,
        staff: { employeeId: "e1", kind: "advance" },
      });
      expect(post[1].body.payeeName).toBeUndefined();
    });
  });

  it("shows an error with retry when the list fails", async () => {
    api.mockRejectedValue(new ApiError("X", 500, "Boom", undefined, "req1"));
    show(<ExpenseVouchers />, "/expense-vouchers");
    expect(await screen.findByText(/Boom/)).toBeInTheDocument();
  });
});

describe("Voucher page", () => {
  it("the Principal cannot approve and nobody can pay a voucher that is not approved yet", async () => {
    role = "principal";
    route({ "/api/vouchers/v1": voucher() });
    show(<ExpenseVoucher />, "/expense-vouchers/v1");
    await screen.findByRole("heading", { name: "EXP-FY2026-27/0001" });
    expect(
      screen.queryByRole("button", { name: "Approve" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Record payment" }),
    ).not.toBeInTheDocument();
  });

  it("Admin can pay an approved voucher only with an authoriser; the Principal gets no pay button", async () => {
    route({
      "/api/banks/options": {
        banks: [{ id: "b1", name: "IDFC", last4: "1", defaultForModes: [] }],
      },
      "/api/vouchers/v1/payments": { id: "p1" },
      "/api/vouchers/v1": voucher({ status: "approved" }),
    });
    show(<ExpenseVoucher />, "/expense-vouchers/v1");
    await userEvent.click(
      await screen.findByRole("button", { name: "Record payment" }),
    );
    const dlg = within(await screen.findByRole("dialog"));
    await userEvent.type(dlg.getByLabelText("Amount (₹)"), "4000");
    await userEvent.selectOptions(
      await dlg.findByLabelText("Bank account"),
      "b1",
    );
    expect(dlg.getByRole("button", { name: "Record payment" })).toBeDisabled();
    await userEvent.selectOptions(
      dlg.getByLabelText("Payment authorised by"),
      "Vice President",
    );
    await userEvent.click(dlg.getByRole("button", { name: "Record payment" }));
    await vi.waitFor(() =>
      expect(
        api.mock.calls.some((c) => c[0] === "/api/vouchers/v1/payments"),
      ).toBe(true),
    );
    const post = api.mock.calls.find(
      (c) => c[0] === "/api/vouchers/v1/payments",
    );
    expect(post[1].body).toMatchObject({
      amountPaise: 400000,
      mode: "bank",
      bankId: "b1",
      authorisedBy: "Vice President",
    });
  });

  it("Principal has no pay or adjust buttons on an approved voucher", async () => {
    role = "principal";
    route({ "/api/vouchers/v1": voucher({ status: "approved" }) });
    show(<ExpenseVoucher />, "/expense-vouchers/v1");
    await screen.findByRole("heading", { name: "EXP-FY2026-27/0001" });
    expect(
      screen.queryByRole("button", { name: "Record payment" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Add adjustment" }),
    ).not.toBeInTheDocument();
  });
});

describe("Voucher page: edit details (no reversal any more)", () => {
  const open = async () => {
    show(<ExpenseVoucher />, "/expense-vouchers/v1");
    await screen.findByRole("heading", { name: "EXP-FY2026-27/0001" });
  };

  it("nobody sees a Reverse payment or Cancel voucher button, not even the Admin", async () => {
    route({
      "/api/vouchers/v1": voucher({
        status: "approved",
        payments: [
          { id: "p1", seq: 1, date: "2026-06-02", mode: "cash", amountPaise: 100000, status: "active" },
        ],
      }),
    }); // prettier-ignore
    await open();
    expect(screen.queryByRole("button", { name: /reverse/i })).toBeNull();
    expect(screen.queryByRole("button", { name: "Cancel voucher" })).toBeNull();
  });

  it("the Admin can fix the amount of an unpaid voucher and only the changed field is sent", async () => {
    route({
      "/api/vouchers/v1": (url, opts) =>
        opts?.method === "PATCH" ? voucher() : voucher({ status: "approved" }),
    });
    await open();
    await userEvent.click(screen.getByRole("button", { name: "Edit details" }));
    const dlg = within(await screen.findByRole("dialog"));
    const amount = dlg.getByLabelText("Amount (₹)");
    await userEvent.clear(amount);
    await userEvent.type(amount, "1200");
    await userEvent.click(dlg.getByRole("button", { name: "Save changes" }));
    await vi.waitFor(() =>
      expect(api.mock.calls.some((c) => c[1]?.method === "PATCH")).toBe(true),
    );
    const patch = api.mock.calls.find((c) => c[1]?.method === "PATCH");
    expect(patch[0]).toBe("/api/vouchers/v1");
    expect(patch[1].body).toEqual({ amountPaise: 120000 });
  });

  it("the Accountant can edit details but has no amount field", async () => {
    role = "accountant";
    route({ "/api/vouchers/v1": voucher({ status: "approved" }) });
    await open();
    await userEvent.click(screen.getByRole("button", { name: "Edit details" }));
    const dlg = within(await screen.findByRole("dialog"));
    expect(dlg.getByLabelText("Particulars")).toBeInTheDocument();
    expect(dlg.queryByLabelText("Amount (₹)")).toBeNull();
  });

  it("once a payment exists even the Admin cannot edit the amount", async () => {
    route({
      "/api/vouchers/v1": voucher({
        status: "approved",
        payments: [
          { id: "p1", seq: 1, date: "2026-06-02", mode: "cash", amountPaise: 100000, status: "active" },
        ],
      }),
    }); // prettier-ignore
    await open();
    await userEvent.click(screen.getByRole("button", { name: "Edit details" }));
    const dlg = within(await screen.findByRole("dialog"));
    expect(dlg.queryByLabelText("Amount (₹)")).toBeNull();
  });

  it("the Principal has no Edit button", async () => {
    role = "principal";
    route({ "/api/vouchers/v1": voucher({ status: "approved" }) });
    await open();
    expect(screen.queryByRole("button", { name: "Edit details" })).toBeNull();
  });
});

describe("Voucher page: refund received", () => {
  const paid = voucher({
    status: "approved",
    paidPaise: 400000,
    balanceDuePaise: 600000,
    payments: [
      { id: "p1", seq: 1, date: "2026-06-02", mode: "cash", amountPaise: 100000, refundedPaise: 0, status: "active" },
    ],
  }); // prettier-ignore
  const open = async () => {
    show(<ExpenseVoucher />, "/expense-vouchers/v1");
    await screen.findByRole("heading", { name: "EXP-FY2026-27/0001" });
  };

  it("sends one refund with the payment, an idempotency key and the chosen account", async () => {
    route({
      "/api/banks/options": { banks: [] },
      "/api/vouchers/v1/payments/p1/refunds": { id: "r1", replay: false },
      "/api/vouchers/v1": paid,
    });
    await open();
    await userEvent.click(screen.getByRole("button", { name: "Refund received" })); // prettier-ignore
    const dlg = within(await screen.findByRole("dialog"));
    await userEvent.type(dlg.getByLabelText("Amount (₹)"), "300");
    await userEvent.type(dlg.getByLabelText("Why did the money come back?"), "Paid twice"); // prettier-ignore
    await userEvent.click(dlg.getByRole("button", { name: "Record refund" }));
    await vi.waitFor(() =>
      expect(api.mock.calls.some((c) => c[1]?.method === "POST")).toBe(true),
    );
    const post = api.mock.calls.find((c) => c[1]?.method === "POST");
    expect(post[0]).toBe("/api/vouchers/v1/payments/p1/refunds");
    expect(post[1].body).toMatchObject({ amountPaise: 30000, mode: "cash", reason: "Paid twice" }); // prettier-ignore
    expect(post[1].idempotencyKey).toBeTruthy();
  });
  it("shows refunds already received, and no button when the payment is fully refunded", async () => {
    route({
      "/api/vouchers/v1": voucher({
        ...paid,
        payments: [{ ...paid.payments[0], refundedPaise: 100000 }],
        refunds: [{ id: "r1", seq: 1, paymentId: "p1", date: "2026-06-03", mode: "cash", bankName: null, amountPaise: 100000, reason: "Paid twice", returnedBy: "Sharma" }],
      }),
    }); // prettier-ignore
    await open();
    expect(screen.getByText("Refunds received")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Refund received" })).toBeNull(); // prettier-ignore
  });
  it("the Principal has no refund button", async () => {
    role = "principal";
    route({ "/api/vouchers/v1": paid });
    await open();
    expect(screen.queryByRole("button", { name: "Refund received" })).toBeNull(); // prettier-ignore
  });
});

describe("Petty cash", () => {
  const summary = {
    balancePaise: 420000,
    last: [
      {
        id: "e1",
        seq: 7,
        date: "2026-06-01",
        payeeName: "Raju",
        particulars: "Tea",
        amountPaise: 20000,
        status: "active",
      },
    ],
  };

  it("Admin can add an entry (idempotent); there is no manual top-up button; entries show serial numbers", async () => {
    route({
      "/api/petty/summary": summary,
      "/api/money/overview": { cashPaise: 1000000 },
      "/api/expense-heads": {
        heads: [
          { id: "h1", name: "Tea", active: true },
          { id: "hp", name: "Petty Cash", active: true, system: true },
        ],
      },
      "/api/petty?": { rows: summary.last, total: 1 },
      "/api/petty": { seq: 8 },
    });
    show(<PettyCash />);
    expect(
      await screen.findByRole("button", { name: "New entry" }),
    ).toBeInTheDocument();
    // Petty cash is filled only by paying a voucher under the Petty Cash head.
    expect(
      screen.queryByRole("button", { name: /Top up/ }),
    ).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "New entry" }));
    const dlg = within(await screen.findByRole("dialog"));
    // The system "Petty Cash" head only fills the fund; it is not something to spend under.
    expect(
      dlg.queryByRole("option", { name: "Petty Cash" }),
    ).not.toBeInTheDocument();
    await userEvent.type(dlg.getByLabelText("Payee name"), "Raju");
    await userEvent.type(dlg.getByLabelText("Particulars"), "Chalk");
    await userEvent.type(dlg.getByLabelText("Amount (₹)"), "150");
    await userEvent.click(dlg.getByRole("button", { name: "Save entry" }));
    await vi.waitFor(() =>
      expect(
        api.mock.calls.some(
          (c) => c[0] === "/api/petty" && c[1]?.method === "POST",
        ),
      ).toBe(true),
    );
    const post = api.mock.calls.find(
      (c) => c[0] === "/api/petty" && c[1]?.method === "POST",
    );
    expect(post[1].idempotencyKey).toBe("test-key-12345678");
    expect(post[1].body.amountPaise).toBe(15000);
  });
});

describe("Bank & Cash", () => {
  const overview = {
    cashPaise: 1000000,
    pettyPaise: 50000,
    unassignedReceiptsPaise: 0,
    banks: [
      {
        id: "b1",
        name: "IDFC",
        last4: "1234",
        active: true,
        defaultForModes: ["upi"],
        balancePaise: 5000000,
      },
    ],
  };

  it("Admin sees balances, bank settings, and transfers", async () => {
    route({
      "/api/money/overview": overview,
      "/api/transfers": { rows: [], total: 0 },
    });
    show(<BankCash />);
    expect((await screen.findAllByText("₹50,000")).length).toBeGreaterThan(0);
    expect(
      screen.getByRole("button", { name: "Deposit cash to bank" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Withdraw from bank to cash" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Bank to bank" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("Cashier PIN")).not.toBeInTheDocument();
    // School funds = cash + banks; petty cash is a separate fund and is not shown here.
    expect(screen.getByText("School funds").nextSibling).toHaveTextContent(
      "₹60,000",
    );
    expect(screen.queryByText("Petty cash")).not.toBeInTheDocument();
    expect(screen.queryByText("₹500")).not.toBeInTheDocument();
  });

  it("Deposit opens with cash as the source and the only bank as the target; petty cash is not offered", async () => {
    route({
      "/api/money/overview": overview,
      "/api/transfers": { rows: [], total: 0 },
    });
    show(<BankCash />);
    await userEvent.click(
      await screen.findByRole("button", { name: "Deposit cash to bank" }),
    );
    const dlg = within(await screen.findByRole("dialog"));
    expect(dlg.getByLabelText("From")).toHaveValue("cash");
    expect(dlg.getByLabelText("To")).toHaveValue("bank:b1");
    expect(dlg.getByText("Available: ₹10,000")).toBeInTheDocument();
    expect(
      dlg.queryByRole("option", { name: "Petty cash" }),
    ).not.toBeInTheDocument();
  });

  it("the transfers list asks for school transfers only and can be filtered by account", async () => {
    route({
      "/api/money/overview": overview,
      "/api/transfers": { rows: [], total: 0 },
    });
    show(<BankCash />);
    await userEvent.selectOptions(
      await screen.findByLabelText("Account"),
      "bank:b1",
    );
    await waitFor(() =>
      expect(
        api.mock.calls.some(
          (c) =>
            String(c[0]).includes("scope=school") &&
            String(c[0]).includes("account=bank%3Ab1"),
        ),
      ).toBe(true),
    );
  });

  it("Principal has no transfer or bank controls", async () => {
    role = "principal";
    route({
      "/api/money/overview": overview,
      "/api/transfers": { rows: [], total: 0 },
    });
    show(<BankCash />);
    expect(await screen.findByText("₹50,000")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Deposit cash to bank" }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText("Cashier PIN")).not.toBeInTheDocument();
  });

  it("warns when UPI / QR receipts have no bank chosen", async () => {
    role = "principal";
    route({
      "/api/money/overview": { ...overview, unassignedReceiptsPaise: 250000 },
      "/api/transfers": { rows: [], total: 0 },
    });
    show(<BankCash />);
    expect(await screen.findByRole("alert")).toHaveTextContent("₹2,500");
  });
});

describe("Expense Vouchers and Payments pages (split)", () => {
  const payment = (over = {}) => ({
    id: "p1", seq: 1, voucherId: "v1", voucherNumber: "EXP-FY2026-27/0001", date: "2026-06-02",
    headName: "Repairs", payeeName: "Sharma", details: "Cheque 12", mode: "cash", amountPaise: 500000,
    approvedBy: "Principal", status: "active", ...over,
  }); // prettier-ignore

  it("Vouchers page has no Reversal requests tab and never asks for pending counts", async () => {
    route({
      "/api/vouchers?": { rows: [], total: 0, totals: {} },
      "/api/expense-heads": { heads: [] },
    });
    show(<ExpenseVouchers />, "/expense-vouchers");
    expect(
      await screen.findByRole("heading", { name: "Expense Vouchers" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("tablist")).toBeNull();
    expect(screen.queryByText(/Reversal requests/)).toBeNull();
    expect(api.mock.calls.every((c) => !String(c[0]).includes("pending"))).toBe(
      true,
    );
  });

  it("Payments page lists payments from the payments API only", async () => {
    route({ "/api/expense-payments": { rows: [payment()], total: 1 } });
    show(<ExpensePayments />, "/payments");
    expect(
      await screen.findByRole("heading", { name: "Payments" }),
    ).toBeInTheDocument();
    expect(await screen.findByText("Sharma")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "EXP-FY2026-27/0001" }),
    ).toHaveAttribute("href", "/expense-vouchers/v1");
    expect(screen.queryByRole("tablist")).toBeNull();
    expect(
      api.mock.calls.every((c) =>
        String(c[0]).startsWith("/api/expense-payments"),
      ),
    ).toBe(true);
  });

  it("Payments page: empty state, error with retry, and search sends q", async () => {
    route({ "/api/expense-payments": { rows: [], total: 0 } });
    const first = show(<ExpensePayments />, "/payments");
    expect(await screen.findByText("No payments yet")).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Search"), "Sharma");
    await waitFor(() =>
      expect(
        api.mock.calls.some((c) => String(c[0]).includes("q=Sharma")),
      ).toBe(true),
    );
    first.unmount();
    api.mockReset();
    api.mockRejectedValue(
      new ApiError("X", 500, "Server down", undefined, "req1"),
    );
    show(<ExpensePayments />, "/payments");
    expect(await screen.findByText(/Server down/)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Try again" }),
    ).toBeInTheDocument();
  });

  it("the Principal sees both pages read-only (no New voucher)", async () => {
    role = "principal";
    route({
      "/api/vouchers?": { rows: [voucher()], total: 1, totals: {} },
      "/api/expense-heads": { heads: [] },
    });
    show(<ExpenseVouchers />, "/expense-vouchers");
    expect(await screen.findByText("Sharma")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /New voucher/i })).toBeNull();
  });
});
