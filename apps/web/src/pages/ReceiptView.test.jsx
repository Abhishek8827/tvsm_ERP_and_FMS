import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "../components/ui";
import { loadTvsmProfile } from "../test/tvsmProfile";
import { ReceiptView } from "./ReceiptView";

vi.mock("../api/client", () => ({ api: vi.fn() }));
vi.mock("../lib/printHtml", () => ({ printHtml: vi.fn().mockResolvedValue() }));
let role = "cashier";
vi.mock("../auth/AuthContext", () => ({
  useAuth: () => ({ role, canDo: (p) => canWith(role, p, []) }),
}));
import { canWith } from "@erp/shared";
import { api } from "../api/client";
import { printHtml } from "../lib/printHtml";

const receipt = {
  id: "r1",
  number: "S-FY2026-27/2054",
  kind: "school",
  fy: "2026-27",
  student: {
    admissionNo: "10",
    name: "Aarav Sharma",
    classKey: "1",
    section: "A",
    contactNo: "9876543210",
  },
  lines: [
    { head: "tuition", label: "Tuition Fees", amountPaise: 100000 },
    { head: "old_fees", label: "Old Fees", amountPaise: 50000 },
  ],
  totalPaise: 150000,
  monthLabel: "June",
  dueAfterPaise: 0,
  dueAfterOldPaise: 0,
  dueAfterNewPaise: 0,
  status: "valid",
  mode: "upi",
  reference: "UPI998877",
  cashierName: "Ramesh",
  issuedAt: "2026-06-10T05:00:00Z",
};
function show(state) {
  return render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <ToastProvider>
        <MemoryRouter initialEntries={[{ pathname: "/receipts/r1", state }]}>
          <Routes>
            <Route path="/receipts/:id" element={<ReceiptView />} />
            <Route path="/collect-fee" element={<p>Collect Fee page</p>} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

describe("a standard head the school renamed", () => {
  it("prints under the name it had when the receipt was issued", async () => {
    loadTvsmProfile();
    api.mockReset();
    role = "cashier";
    api.mockResolvedValue({
      ...receipt,
      lines: [
        {
          head: "tuition",
          label: "Monthly Fee",
          renamed: true,
          amountPaise: 100000,
        },
      ],
      totalPaise: 100000,
    });
    show();
    expect((await screen.findAllByText("Monthly Fee")).length).toBe(2);
    expect(screen.queryByText("Tuition Fees")).toBeNull();
  });
});

describe("the school's own fee heads on the printed receipt", () => {
  it("prints a row with the head's name and amount, right after tuition", async () => {
    loadTvsmProfile();
    api.mockReset();
    role = "cashier";
    api.mockResolvedValue({
      ...receipt,
      lines: [
        { head: "tuition", label: "Tuition Fees", amountPaise: 100000 },
        { head: "x_lab", label: "Lab Fee", amountPaise: 20000 },
      ],
      totalPaise: 120000,
    });
    show();
    const rows = await screen.findAllByText("Lab Fee");
    expect(rows).toHaveLength(2); // student copy and office copy
    const tr = rows[0].closest("tr");
    expect(tr).toHaveTextContent("200");
    expect(tr.previousElementSibling).toHaveTextContent("Tuition Fees");
  });
});

describe("Receipt view", () => {
  beforeEach(() => {
    loadTvsmProfile();
    api.mockReset();
    role = "cashier";
    printHtml.mockReset();
    printHtml.mockResolvedValue();
    localStorage.removeItem("erp.autoPrintReceipt");
  });

  it("with 'Print automatically' on, a new receipt prints its original by itself, once", async () => {
    localStorage.setItem("erp.autoPrintReceipt", "1");
    api.mockResolvedValue(receipt);
    show({ fresh: true });
    await vi.waitFor(() => expect(printHtml).toHaveBeenCalledTimes(1));
    // the original is used up: only a DUPLICATE print is offered now
    expect(
      await screen.findByRole("button", { name: /duplicate/i }),
    ).toBeInTheDocument();
    expect(printHtml).toHaveBeenCalledTimes(1);
    localStorage.removeItem("erp.autoPrintReceipt");
  });

  it("ticking 'Print automatically' is remembered", async () => {
    api.mockResolvedValue(receipt);
    show({ fresh: true });
    await userEvent.click(
      await screen.findByLabelText("Print automatically after collecting"),
    );
    expect(localStorage.getItem("erp.autoPrintReceipt")).toBe("1");
  });

  it("a receipt opened from a list never prints by itself, even with the choice on", async () => {
    localStorage.setItem("erp.autoPrintReceipt", "1");
    api.mockResolvedValue(receipt);
    show({});
    expect(
      await screen.findByRole("button", { name: "Print duplicate" }),
    ).toBeInTheDocument();
    expect(printHtml).not.toHaveBeenCalled();
  });

  it("a fresh receipt has a Back to Collect Fee button that returns to Collect Fee", async () => {
    api.mockResolvedValue(receipt);
    show({ fresh: true });
    await userEvent.click(
      await screen.findByRole("button", { name: /Back to Collect Fee/ }),
    );
    expect(await screen.findByText("Collect Fee page")).toBeInTheDocument();
  });

  it("prints a Student copy and an Office copy with the number, title, month and total", async () => {
    api.mockResolvedValue(receipt);
    show({ fresh: true });
    // The title now follows the approved design: "SCHOOL FEES RECEIPT" (transport: "TRANSPORT FEES RECEIPT").
    expect(await screen.findAllByText("SCHOOL FEES RECEIPT")).toHaveLength(2);
    expect(screen.getByText(/STUDENT COPY/)).toBeInTheDocument();
    expect(screen.getByText(/OFFICE COPY/)).toBeInTheDocument();
    // The paper shows the same full receipt number as the lists (both copies).
    expect(screen.getAllByText("S-FY2026-27/2054")).toHaveLength(2);
    expect(
      screen.getByRole("heading", { name: /S-FY2026-27\/2054/ }),
    ).toBeInTheDocument();
    // Letterhead of the approved design: name, address line, affiliation no. (school code is no longer printed).
    expect(
      screen.getAllByText("THAKUR VIRENDRA SINGH MEMORIAL SCHOOL"),
    ).toHaveLength(2);
    expect(
      screen.getAllByText("NEPANAGAR, Dist. Burhanpur (M.P.) 450221"),
    ).toHaveLength(2);
    expect(screen.getAllByText("Affiliation No. 572078")).toHaveLength(2);
    expect(screen.getAllByText("Total Fees Paid")).toHaveLength(2);
    expect(screen.getAllByText("Payment Details")).toHaveLength(2);
    expect(screen.getAllByText("Depositor's Sign")).toHaveLength(2);
    expect(screen.getAllByText(/Balance due after this receipt/)).toHaveLength(
      2,
    );
    expect(screen.queryByText("DUPLICATE")).toBeNull();
  });

  it("prints every fee row of the receipt book (a dash when unpaid) and one row per payment", async () => {
    api.mockResolvedValue({
      ...receipt,
      mode: "split",
      payments: [
        { mode: "cash", amountPaise: 100000 },
        { mode: "upi", amountPaise: 50000, reference: "TXN123456" },
      ],
    });
    show({ fresh: true });
    await screen.findAllByText("SCHOOL FEES RECEIPT");
    for (const label of [
      "Form Fees",
      "Admission Fees",
      "Tuition Fees",
      "Old Fees",
      "T.C.",
      "Other",
    ])
      expect(screen.getAllByText(label)).toHaveLength(2);
    expect(screen.getAllByText("–").length).toBeGreaterThanOrEqual(2 * 4); // 4 unpaid rows per copy
    expect(screen.getAllByText("Cash")).toHaveLength(2);
    expect(screen.getAllByText("Online (UPI)")).toHaveLength(2);
    expect(screen.getAllByText("Ref: TXN123456")).toHaveLength(2);
  });

  it("a transport receipt has its own title and rows", async () => {
    api.mockResolvedValue({
      ...receipt,
      kind: "transport",
      lines: [{ head: "transport", amountPaise: 30000 }],
      totalPaise: 30000,
    });
    show({ fresh: true });
    expect(await screen.findAllByText("TRANSPORT FEES RECEIPT")).toHaveLength(
      2,
    );
    expect(screen.getAllByText("Transport Fees (New)").length).toBe(2);
    expect(screen.queryByText("Admission Fees")).toBeNull();
  });

  it("a fresh receipt prints once as the original; after that only a DUPLICATE print is offered", async () => {
    api.mockImplementation(async (url) =>
      String(url).endsWith("/reprint")
        ? { ...receipt, duplicate: true }
        : receipt,
    );
    show({ fresh: true });
    await userEvent.click(
      await screen.findByRole("button", { name: "Print receipt" }),
    );
    expect(printHtml).toHaveBeenCalledTimes(1);
    // Only the receipt is printed (no menu, clock or page chrome).
    const sent = printHtml.mock.calls[0][0];
    expect(sent.html).toContain("STUDENT COPY");
    expect(sent.html).toContain("OFFICE COPY");
    expect(sent.html).not.toContain("Sign out");
    expect(sent.css).toContain("@page");
    await userEvent.click(
      await screen.findByRole("button", { name: "Print duplicate" }),
    );
    // Two small stamps, plus a light diagonal DUPLICATE watermark behind each of the two copies.
    const marks = await screen.findAllByText("DUPLICATE");
    expect(marks.filter((m) => m.classList.contains("dup"))).toHaveLength(2);
    expect(marks.filter((m) => m.classList.contains("wm"))).toHaveLength(2);
    expect(api).toHaveBeenCalledWith("/api/receipts/r1/reprint", {
      method: "POST",
    });
    // The duplicate print carries the DUPLICATE stamp.
    expect(printHtml).toHaveBeenCalledTimes(2);
    expect(printHtml.mock.calls[1][0].html).toContain("DUPLICATE");
  });

  it("an old receipt opened later offers only Print duplicate, and WhatsApp opens a wa.me link", async () => {
    api.mockResolvedValue(receipt);
    show(undefined);
    expect(
      await screen.findByRole("button", { name: "Print duplicate" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Print receipt" })).toBeNull();
    const wa = screen.getByRole("link", { name: "Send on WhatsApp" });
    expect(wa.getAttribute("href")).toMatch(
      /^https:\/\/wa\.me\/919876543210\?text=/,
    );
  });

  it("shows an error state when the receipt cannot be loaded", async () => {
    api.mockRejectedValue(new Error("Receipt not found."));
    show({ fresh: true });
    expect(await screen.findByText("Receipt not found.")).toBeInTheDocument();
  });

  it("shows old dues and new dues separately, and no second village field", async () => {
    api.mockResolvedValue({
      ...receipt,
      dueAfterOldPaise: 50000,
      dueAfterNewPaise: 70000,
      student: { ...receipt.student, address: "Ward 4", village: "Khakner" },
    });
    show();
    expect((await screen.findAllByText(/Old Dues/)).length).toBe(2);
    expect(screen.getAllByText(/New Dues/).length).toBe(2);
    expect(screen.queryByText(/Khakner/)).not.toBeInTheDocument();
  });

  it("prints Advance adjusted when an advance from the last year covered fees, and nothing when it did not", async () => {
    api.mockResolvedValue({ ...receipt, advanceAdjustedPaise: 150000 });
    show();
    expect((await screen.findAllByText(/Advance adjusted/)).length).toBe(2);
  });

  it("an ordinary receipt has no Advance adjusted line", async () => {
    api.mockResolvedValue({ ...receipt, advanceAdjustedPaise: 0 });
    show();
    await screen.findAllByText(/Old Dues/);
    expect(screen.queryByText(/Advance adjusted/)).not.toBeInTheDocument();
  });

  const today = () => ({ ...receipt, issuedAt: new Date().toISOString() });
  const cancelButton = () =>
    screen.queryByRole("button", { name: "Cancel receipt" });

  it("Admin, Cashier and Accountant see Cancel receipt on today's receipt; Principal does not", async () => {
    api.mockResolvedValue(today());
    for (const who of ["admin", "cashier", "accountant"]) {
      role = who;
      const v = show();
      expect(
        await screen.findByRole("button", { name: "Cancel receipt" }),
        who,
      ).toBeInTheDocument();
      v.unmount();
    }
    role = "principal";
    show();
    await screen.findAllByText(/Old Dues/);
    expect(cancelButton()).not.toBeInTheDocument();
    role = "cashier";
  });

  it("a receipt of an earlier day has no cancel button for anyone, with a note why", async () => {
    api.mockResolvedValue(receipt); // issued in June
    for (const who of ["admin", "cashier"]) {
      role = who;
      const v = show();
      expect(
        await screen.findByText(/only on the day it was issued/),
        who,
      ).toBeInTheDocument();
      expect(cancelButton()).not.toBeInTheDocument();
      v.unmount();
    }
    role = "cashier";
  });

  it("the Cashier cancels with a reason straight away: one POST to /cancel, no request step", async () => {
    api.mockResolvedValue(today());
    show();
    await userEvent.click(
      await screen.findByRole("button", { name: "Cancel receipt" }),
    );
    expect(screen.queryByText(/Request cancellation/)).not.toBeInTheDocument();
    await userEvent.type(screen.getByRole("textbox"), "Wrong student");
    await userEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Cancel receipt",
      }),
    );
    await vi.waitFor(() =>
      expect(api).toHaveBeenCalledWith(
        "/api/receipts/r1/cancel",
        expect.objectContaining({
          method: "POST",
          body: { reason: "Wrong student" },
        }),
      ),
    );
  });

  it("a cancelled receipt shows the CANCELLED stamp and no cancel button", async () => {
    role = "admin";
    api.mockResolvedValue({
      ...receipt,
      status: "cancelled",
      cancellation: {
        reason: "Duplicate entry",
        decidedByName: "Ramesh",
        decidedAt: "2026-06-10T06:00:00Z",
      },
    });
    show();
    expect((await screen.findAllByText("CANCELLED")).length).toBe(2);
    expect(screen.getByText(/Duplicate entry \(by Ramesh/)).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Cancel receipt" }),
    ).not.toBeInTheDocument();
  });
});
