import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "../components/ui";
import { CollectFee } from "./CollectFee";

vi.mock("../api/client", () => ({
  api: vi.fn(),
  newIdempotencyKey: () => "test-key-12345678",
}));
import { api } from "../api/client";

const student = {
  id: "s1",
  admissionNo: "10",
  name: "Aarav Sharma",
  classKey: "1",
  section: "A",
  fatherName: "Rajesh",
  status: "active",
  usesTransport: true,
};
const dues = (over = {}) => ({
  kind: "school",
  fy: "2026-27",
  remaining: { tuition: 100000, old_fees: 0 },
  nextReceiptNumber: "S-FY2026-27/0004",
  dueNowPaise: 100000,
  instalments: [
    {
      period: "2026-06",
      dueDate: "2026-06-15",
      due: 100000,
      isDue: true,
      isOverdue: false,
    },
  ],
  ...over,
});
function show(path = "/") {
  return render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <ToastProvider>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/" element={<CollectFee />} />
            <Route path="/receipts/:id" element={<p>Receipt page</p>} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
}
async function pickStudent() {
  await userEvent.type(screen.getByLabelText("Search student"), "aarav");
  await userEvent.click(
    await screen.findByRole("button", { name: /Aarav Sharma/ }),
  );
}

describe("Collect Fee", () => {
  beforeEach(() => {
    api.mockReset();
  });

  it("shows a friendly picture before a student is searched, and removes it once typing starts", async () => {
    api.mockResolvedValue({ rows: [] });
    show();
    expect(screen.getByTestId("find-student-art")).toBeInTheDocument();
    expect(
      screen.getByText("Find a student to get started"),
    ).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Search student"), "aa");
    await waitFor(() =>
      expect(screen.queryByTestId("find-student-art")).toBeNull(),
    );
  });

  it("Enter picks the highlighted search result (arrow keys move it)", async () => {
    api.mockImplementation(async (url) => {
      if (String(url).startsWith("/api/students?")) {
        return {
          rows: [
            { ...student, id: "s1", name: "Aarav Sharma" },
            { ...student, id: "s2", name: "Aarav Verma", admissionNo: "11" },
          ],
        };
      }
      if (url === "/api/students/s2")
        return { ...student, id: "s2", name: "Aarav Verma" };
      if (String(url).includes("/dues")) return dues();
      throw new Error(`unexpected ${url}`);
    });
    show();
    const box = screen.getByLabelText("Search student");
    await userEvent.type(box, "aarav");
    await screen.findByRole("button", { name: /Aarav Verma/ });
    await userEvent.keyboard("{ArrowDown}{Enter}");
    expect(await screen.findByLabelText(/Tuition fees/)).toBeInTheDocument();
    expect(screen.getByText(/Aarav Verma/)).toBeInTheDocument();
    expect(screen.queryByLabelText("Search student")).toBeNull();
  });

  it("opens with the student already chosen when the link has ?student=", async () => {
    api.mockImplementation(async (url) => {
      if (url === "/api/students/s1") return student;
      if (String(url).includes("/dues")) return dues();
      throw new Error(`unexpected ${url}`);
    });
    show("/?student=s1");
    expect(await screen.findByText(/Aarav Sharma/)).toBeInTheDocument();
    expect(await screen.findByLabelText(/Tuition fees/)).toBeInTheDocument();
    expect(screen.queryByLabelText("Search student")).toBeNull();
  });
  it("does not say 'Loading banks' when UPI is not ticked (U5)", async () => {
    api.mockImplementation(async (url) => {
      if (url === "/api/students/s1") return student;
      if (String(url).includes("/dues")) return dues();
      return {};
    });
    show("/?student=s1");
    expect(await screen.findByLabelText(/Tuition fees/)).toBeInTheDocument();
    expect(screen.queryByText(/Loading banks/)).toBeNull();
    expect(api).not.toHaveBeenCalledWith("/api/banks/options");
  });

  it("does not preselect an inactive student", async () => {
    api.mockImplementation(async (url) => {
      if (url === "/api/students/s1") return { ...student, status: "inactive" };
      throw new Error(`unexpected ${url}`);
    });
    show("/?student=s1");
    expect(await screen.findByText(/is inactive/)).toBeInTheDocument();
    expect(screen.getByLabelText("Search student")).toBeInTheDocument();
  });

  it("B9: says to close the old year and offers nothing to collect", async () => {
    api.mockImplementation(async (url) => {
      if (url === "/api/students/s1") return student;
      if (String(url).startsWith("/api/students/s1/dues"))
        return dues({ olderDues: [{ fy: "2025-26", duePaise: 360000 }] });
      return { rows: [], banks: [] };
    });
    show("/?student=s1");
    expect(await screen.findByText(/₹3,600 of 2025-26/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Collect/ })).toBeNull();
  });

  it("finds a student, collects, sends an Idempotency-Key and opens the receipt", async () => {
    api.mockImplementation(async (url, opts) => {
      if (String(url).startsWith("/api/students?")) return { rows: [student] };
      if (String(url).includes("/dues")) return dues();
      if (url === "/api/receipts")
        return { id: "r1", number: "S-FY2026-27/0001" };
      throw new Error(`unexpected ${url} ${opts?.method}`);
    });
    show();
    await pickStudent();
    await userEvent.type(await screen.findByLabelText(/Tuition fees/), "1000");
    expect(screen.getByText("Total to collect: ₹1,000")).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: /Collect ₹1,000/ }),
    );
    expect(await screen.findByText("Receipt page")).toBeInTheDocument();
    const post = api.mock.calls.find((c) => c[0] === "/api/receipts");
    expect(post[1].idempotencyKey).toBe("test-key-12345678");
    expect(post[1].body).toMatchObject({
      studentId: "s1",
      kind: "school",
      mode: "cash",
      input: { newPaise: 100000, oldPaise: 0 },
    });
  });

  it("New student, not in the system: saves the form first, then collects, with separate keys", async () => {
    api.mockImplementation(async (url, opts) => {
      if (url === "/api/admissions" && opts?.method === "POST")
        return {
          id: "a1",
          formNo: "NEW/2026-27/001",
          dues: {
            form: { leftPaise: 10000 },
            admission: { leftPaise: 250000 },
          },
        };
      if (url === "/api/admissions/a1/receipts")
        return { receipt: { id: "r9", number: "A-FY2026-27/0001" } };
      if (url === "/api/banks/options") return { banks: [] };
      throw new Error(`unexpected ${url} ${opts?.method}`);
    });
    show();
    await userEvent.click(
      await screen.findByRole("button", {
        name: "New student, not in the system",
      }),
    );
    const save = screen.getByRole("button", {
      name: "Save details and continue",
    });
    expect(save).toBeDisabled();
    await userEvent.type(screen.getByLabelText("Student name"), "Riya Sen");
    await userEvent.selectOptions(screen.getByLabelText("Class"), "LKG");
    await userEvent.type(screen.getByLabelText("Contact no."), "9876543210");
    await userEvent.type(screen.getByLabelText("Address"), "Nepanagar");
    expect(screen.getByLabelText("Form no.")).toHaveValue("Auto generated");
    await userEvent.click(save);
    expect(
      await screen.findByDisplayValue("NEW/2026-27/001"),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Form fee (₹)")).toHaveValue("100");
    expect(screen.getByLabelText("Admission fee (₹)")).toHaveValue("2500");
    expect(screen.getByText("Total to collect: ₹2,600")).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: /Collect ₹2,600/ }),
    );
    expect(await screen.findByText("Receipt page")).toBeInTheDocument();
    const [form, rec] = ["/api/admissions", "/api/admissions/a1/receipts"].map(
      (u) => api.mock.calls.find((c) => c[0] === u && c[1]?.method === "POST"),
    );
    expect(form[1].body).toMatchObject({
      name: "Riya Sen",
      classKey: "LKG",
      contactNo: "9876543210",
    });
    expect(rec[1].body).toMatchObject({
      mode: "cash",
      input: { formPaise: 10000, admissionPaise: 250000 },
    });
    expect(form[1].idempotencyKey).toBeTruthy();
  });

  const banksReply = (defaults = ["upi"]) => ({
    banks: [
      { id: "b1", name: "IDFC", last4: "1234", defaultForModes: defaults },
      { id: "b2", name: "Kotak", last4: "9876", defaultForModes: [] },
    ],
  });

  it("shows Old | School | Transport receivable, paid and due under the student row, and the payment date instead of the due date", async () => {
    const item = (head, amount, paid, due) => ({
      id: head,
      head,
      amount,
      paid,
      concession: 0,
      due,
    });
    api.mockImplementation(async (url) => {
      if (String(url).startsWith("/api/students?")) return { rows: [student] };
      if (String(url).includes("kind=transport"))
        return dues({
          kind: "transport",
          instalments: [
            {
              period: "2026-06",
              dueDate: "2026-06-15",
              due: 30000,
              isDue: true,
              isOverdue: false,
              items: [item("transport", 80000, 50000, 30000)],
            },
          ],
        });
      if (String(url).includes("/dues"))
        return dues({
          paidOn: { "2026-06": "2026-06-12" },
          instalments: [
            {
              period: "2026-06",
              dueDate: "2026-06-15",
              due: 100000,
              isDue: true,
              isOverdue: false,
              items: [item("tuition", 150000, 50000, 100000)],
            },
            {
              period: "old",
              dueDate: "2026-04-01",
              due: 20000,
              isDue: true,
              isOverdue: true,
              items: [item("old_fees", 70000, 50000, 20000)],
            },
          ],
        });
      throw new Error(`unexpected ${url}`);
    });
    show();
    await pickStudent();
    const old = await screen.findByTestId("summary-old");
    expect(old).toHaveTextContent("Receivable ₹700");
    expect(old).toHaveTextContent("Paid ₹500");
    expect(old).toHaveTextContent("Due ₹200");
    expect(screen.getByTestId("summary-school")).toHaveTextContent(
      "Receivable ₹1,500",
    );
    expect(screen.getByTestId("summary-school")).toHaveTextContent(
      "Due ₹1,000",
    );
    expect(screen.getByTestId("summary-transport")).toHaveTextContent(
      "Receivable ₹800",
    );
    expect(screen.getByTestId("summary-transport")).toHaveTextContent(
      "Paid ₹500",
    );
    expect(
      screen.getByRole("columnheader", { name: "Payment date" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("columnheader", { name: "Due date" })).toBeNull();
    expect(await screen.findByText("12 Jun 2026")).toBeInTheDocument();
  });

  it("the transport block is left out for a student who does not use the bus and has no transport fees", async () => {
    api.mockImplementation(async (url) => {
      if (String(url).startsWith("/api/students?"))
        return { rows: [{ ...student, usesTransport: false }] };
      if (String(url).includes("kind=transport"))
        return dues({
          kind: "transport",
          instalments: [],
          student: { usesTransport: false },
        });
      if (String(url).includes("/dues"))
        return dues({ student: { usesTransport: false } });
      throw new Error(`unexpected ${url}`);
    });
    show();
    await pickStudent();
    await screen.findByTestId("summary-school");
    expect(screen.queryByTestId("summary-transport")).toBeNull();
  });

  it("shows the real next receipt number, all six fee boxes, a sticky student header and no joke text", async () => {
    api.mockImplementation(async (url) => {
      if (String(url).startsWith("/api/students?")) return { rows: [student] };
      if (String(url).includes("/dues")) return dues();
      throw new Error(`unexpected ${url}`);
    });
    show();
    await pickStudent();
    await screen.findByLabelText(/Tuition fees/);
    expect(screen.getByText("S-FY2026-27/0004")).toBeInTheDocument();
    expect(screen.queryByText(/Auto generated/)).toBeNull();
    for (const label of [
      /Tuition fees/,
      /Old fees/,
      /Form fees/,
      /Admission fees/,
      /T\.C\. fees/,
      /Other fees/,
    ]) {
      expect(screen.getByLabelText(label)).toBeInTheDocument();
    }
    // The student header stays on screen while the page scrolls.
    expect(
      screen.getByRole("button", { name: /Change student/ }).closest(".sticky"),
    ).not.toBeNull();
    // Student details are shown once (header), not repeated in the payment panel.
    expect(screen.getAllByText(/Rajesh/)).toHaveLength(1);
    for (const joke of [
      /school bell/,
      /accountant is smiling/,
      /no hide-and-seek/,
      /deserve a medal/,
    ]) {
      expect(screen.queryByText(joke)).toBeNull();
    }
    // The Payable / Cash / Online / Received line was removed on request (2026-11-08).
    expect(screen.queryByLabelText("Payment summary")).toBeNull();
    expect(screen.queryByText("Payable")).toBeNull();
  });

  it("any amount up to what is pending can be collected, and more than pending is refused before the click", async () => {
    api.mockImplementation(async (url) => {
      if (String(url).startsWith("/api/students?")) return { rows: [student] };
      return dues({ remaining: { tuition: 600000, old_fees: 0 } });
    });
    show();
    await pickStudent();
    const tuition = await screen.findByLabelText(/Tuition fees/);
    await userEvent.clear(tuition);
    await userEvent.type(tuition, "5000");
    expect(screen.getByText("Total to collect: ₹5,000")).toBeInTheDocument();
    expect(screen.getByText(/Pending ₹6,000/)).toBeInTheDocument();
    await userEvent.clear(tuition);
    await userEvent.type(tuition, "7000");
    expect(
      await screen.findByText(/More than pending \(₹6,000\)/),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Collect/ })).toBeDisabled();
  });

  it("new fees cannot be paid while old fees stay pending, the same rule the server enforces", async () => {
    api.mockImplementation(async (url) => {
      if (String(url).startsWith("/api/students?")) return { rows: [student] };
      return dues({ remaining: { tuition: 100000, old_fees: 50000 } });
    });
    show();
    await pickStudent();
    const old = await screen.findByLabelText(/Old fees/);
    await userEvent.clear(old);
    await userEvent.type(old, "200");
    await userEvent.type(screen.getByLabelText(/Tuition fees/), "300");
    expect(await screen.findByText("Clear old fees first")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Collect/ })).toBeDisabled();
  });

  it("the month table shows how the amount is divided over the months, oldest first", async () => {
    const inst = (period, due, isDue) => ({
      period,
      dueDate: `${period}-10`,
      due,
      isDue,
      isOverdue: false,
      items: [{ head: "tuition", due }],
    });
    api.mockImplementation(async (url) => {
      if (String(url).startsWith("/api/students?")) return { rows: [student] };
      return dues({
        remaining: { tuition: 300000, old_fees: 0 },
        instalments: [
          inst("2026-06", 100000, true),
          inst("2026-07", 100000, true),
          inst("2026-08", 100000, false),
        ],
      });
    });
    show();
    await pickStudent();
    const tuition = await screen.findByLabelText(/Tuition fees/);
    await userEvent.clear(tuition);
    await userEvent.type(tuition, "1500");
    const june = screen.getByText("Jun 2026").closest("tr");
    const july = screen.getByText("Jul 2026").closest("tr");
    const august = screen.getByText("Aug 2026").closest("tr");
    expect(june).toHaveTextContent("₹1,000₹1,000₹0"); // pending, paying now, left after
    expect(july).toHaveTextContent("₹1,000₹500₹500");
    expect(august).toHaveTextContent("₹1,000-₹1,000");
  });

  it('has no "add another bank" function, keeps the Cash and Bank rows a fixed single line, and shows the dues left after this payment', async () => {
    api.mockImplementation(async (url) => {
      if (String(url).startsWith("/api/students?")) return { rows: [student] };
      if (url === "/api/banks/options") return banksReply();
      return dues({ remaining: { tuition: 600000, old_fees: 0 } });
    });
    show();
    await pickStudent();
    const tuition = await screen.findByLabelText(/Tuition fees/);
    await userEvent.clear(tuition);
    await userEvent.type(tuition, "4000");
    // The Bank row is always there (greyed out) so the layout never jumps when UPI is ticked.
    expect(screen.getByLabelText("Bank account")).toBeDisabled();
    expect(screen.getByLabelText(/UPI \/ QR reference/)).toBeDisabled();
    await userEvent.click(screen.getByRole("checkbox", { name: "UPI / QR" }));
    expect(screen.getByLabelText("Bank account")).toBeEnabled();
    expect(screen.queryByText(/Add another bank/)).toBeNull();
    expect(screen.queryByText(/Remove this bank/)).toBeNull();
    expect(
      screen.getByText(/Dues after payment/).closest("p"),
    ).toHaveTextContent("₹2,000");
  });

  it("UPI needs a reference and a bank (the default bank is preselected) before Collect is allowed", async () => {
    api.mockImplementation(async (url) => {
      if (String(url).startsWith("/api/students?")) return { rows: [student] };
      if (url === "/api/banks/options") return banksReply();
      if (url === "/api/receipts")
        return { id: "r1", number: "S-FY2026-27/0001" };
      return dues();
    });
    show();
    await pickStudent();
    await userEvent.type(await screen.findByLabelText(/Tuition fees/), "1000");
    await userEvent.click(screen.getByRole("checkbox", { name: "Cash" })); // cash off
    await userEvent.click(screen.getByRole("checkbox", { name: "UPI / QR" })); // UPI on
    expect(screen.getByRole("button", { name: /Collect/ })).toBeDisabled();
    await userEvent.type(
      screen.getByLabelText(/UPI \/ QR reference/),
      "UPI998877",
    );
    await vi.waitFor(() =>
      expect(screen.getByLabelText("Bank account")).toHaveValue("b1"),
    );
    expect(screen.getByRole("button", { name: /Collect/ })).toBeEnabled();
    await userEvent.click(screen.getByRole("button", { name: /Collect/ }));
    await screen.findByText("Receipt page");
    const post = api.mock.calls.find((c) => c[0] === "/api/receipts");
    expect(post[1].body).toMatchObject({
      mode: "upi",
      reference: "UPI998877",
      bankId: "b1",
    });
  });

  it("cash + UPI (no checkbox): the UPI box takes what cash leaves, must add up, then posts payments[]", async () => {
    api.mockImplementation(async (url) => {
      if (String(url).startsWith("/api/students?")) return { rows: [student] };
      if (url === "/api/banks/options") return banksReply();
      if (url === "/api/receipts")
        return { id: "r1", number: "S-FY2026-27/0001" };
      // ₹5,000 pending, so a ₹3,500 payment is a real, allowed amount.
      return dues({ remaining: { tuition: 500000, old_fees: 0 } });
    });
    show();
    await pickStudent();
    await userEvent.type(await screen.findByLabelText(/Tuition fees/), "3500");
    await userEvent.click(screen.getByRole("checkbox", { name: "UPI / QR" }));
    await userEvent.clear(screen.getByLabelText(/Cash amount/));
    await userEvent.type(screen.getByLabelText(/Cash amount/), "2000");
    // The bank box fills itself with the rest.
    expect(screen.getByLabelText(/Bank amount/)).toHaveValue("1500");
    await userEvent.type(
      screen.getByLabelText(/UPI \/ QR reference/),
      "UTR123456",
    );
    await vi.waitFor(() =>
      expect(screen.getByLabelText("Bank account")).toHaveValue("b1"),
    );
    // A typed bank amount that does not add up is refused.
    await userEvent.clear(screen.getByLabelText(/Bank amount/));
    await userEvent.type(screen.getByLabelText(/Bank amount/), "1000");
    expect(await screen.findByText(/₹500 still missing/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Collect/ })).toBeDisabled();
    await userEvent.clear(screen.getByLabelText(/Bank amount/));
    await userEvent.type(screen.getByLabelText(/Bank amount/), "1500");
    // The warning is gone once the payments add up (no celebratory message any more).
    await vi.waitFor(() =>
      expect(
        screen.queryByText(/still missing|extra\./),
      ).not.toBeInTheDocument(),
    );
    await vi.waitFor(() =>
      expect(screen.getByRole("button", { name: /Collect/ })).toBeEnabled(),
    );
    await userEvent.click(screen.getByRole("button", { name: /Collect/ }));
    await screen.findByText("Receipt page");
    const post = api.mock.calls.find((c) => c[0] === "/api/receipts");
    expect(post[1].body.mode).toBeUndefined();
    expect(post[1].body.payments).toEqual([
      { mode: "cash", amountPaise: 200000 },
      {
        mode: "upi",
        amountPaise: 150000,
        bankId: "b1",
        reference: "UTR123456",
      },
    ]);
  });

  it('there is no split checkbox and no separate "Payment Details" window any more', async () => {
    api.mockImplementation(async (url) =>
      String(url).startsWith("/api/students?") ? { rows: [student] } : dues(),
    );
    show();
    await pickStudent();
    await screen.findByLabelText(/Tuition fees/);
    expect(screen.queryByLabelText(/more than one mode/)).toBeNull();
    expect(screen.queryByText("Payment Details")).toBeNull();
    expect(screen.queryByText("Fees to collect")).toBeNull();
    expect(screen.getByText("Collect & Pay")).toBeInTheDocument();
  });

  it("the amount boxes start with what is due today (old fees + due months), and can be lowered", async () => {
    api.mockImplementation(
      async (url) =>
      String(url).startsWith('/api/students?')
        ? { rows: [student] }
        : dues({
            remaining: { tuition: 450000, old_fees: 200000 },
            dueNowPaise: 300000,
            instalments: [
              { period: '2026-06', dueDate: '2026-06-15', due: 150000, isDue: false, isOverdue: true, items: [{ head: 'tuition', due: 150000 }] },
              { period: '2026-07', dueDate: '2026-07-15', due: 150000, isDue: true, isOverdue: false, items: [{ head: 'tuition', due: 150000 }] },
              { period: '2026-08', dueDate: '2026-08-15', due: 150000, isDue: false, isOverdue: false, items: [{ head: 'tuition', due: 150000 }] },
            ],
          }), // prettier-ignore
    );
    show();
    await pickStudent();
    expect(await screen.findByLabelText(/Tuition fees/)).toHaveValue("3000");
    expect(screen.getByLabelText(/Old fees/)).toHaveValue("2000");
    expect(screen.getByText("Total to collect: ₹5,000")).toBeInTheDocument();
    expect(screen.getByLabelText(/Cash amount/)).toHaveValue("5000");
    await userEvent.clear(screen.getByLabelText(/Tuition fees/));
    await userEvent.type(screen.getByLabelText(/Tuition fees/), "1500");
    expect(screen.getByText("Total to collect: ₹3,500")).toBeInTheDocument();
  });

  it("without a default bank the Cashier must choose one for UPI / QR", async () => {
    api.mockImplementation(async (url) => {
      if (String(url).startsWith("/api/students?")) return { rows: [student] };
      if (url === "/api/banks/options") return banksReply([]);
      return dues();
    });
    show();
    await pickStudent();
    await userEvent.type(await screen.findByLabelText(/Tuition fees/), "1000");
    await userEvent.click(screen.getByRole("checkbox", { name: "Cash" }));
    await userEvent.click(screen.getByRole("checkbox", { name: "UPI / QR" }));
    await userEvent.type(
      screen.getByLabelText(/UPI \/ QR reference/),
      "QR12345678",
    );
    expect(screen.getByRole("button", { name: /Collect/ })).toBeDisabled();
    await userEvent.selectOptions(
      await screen.findByLabelText("Bank account"),
      "b2",
    );
    expect(screen.getByRole("button", { name: /Collect/ })).toBeEnabled();
  });

  it("transport tab asks for transport dues and has no T.C. / Other boxes", async () => {
    api.mockImplementation(async (url) =>
      String(url).startsWith("/api/students?") ? { rows: [student] } : dues(),
    );
    show();
    await pickStudent();
    await screen.findByLabelText(/Tuition fees/);
    expect(screen.getByLabelText(/T\.C\./)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("tab", { name: "Transport Fees" }));
    await screen.findByLabelText(/Transport fees \(₹\)/);
    expect(screen.queryByLabelText(/T\.C\./)).toBeNull();
    await waitFor(() =>
      expect(
        api.mock.calls.some((c) => String(c[0]).includes("kind=transport")),
      ).toBe(true),
    );
  });

  it('a refused field is shown at the field with its name, not as a bare "Some fields are invalid"', async () => {
    api.mockImplementation(async (url) => {
      if (String(url).startsWith("/api/students?")) return { rows: [student] };
      if (String(url).includes("/dues")) return dues();
      throw Object.assign(new Error("Some fields are invalid."), {
        status: 400,
        requestId: "abc-123",
        fields: { "input.oldPaise": "Too small: expected number to be >=0" },
      });
    });
    show();
    await pickStudent();
    await userEvent.type(await screen.findByLabelText(/Tuition fees/), "1000");
    await userEvent.click(
      screen.getByRole("button", { name: /Collect ₹1,000/ }),
    );
    // The toast names the box, the box itself shows the reason and gets the cursor.
    expect(
      await screen.findByText(/Please correct: Old fees - Too small/),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Some fields are invalid/)).toBeNull();
    expect(screen.getByLabelText(/Old fees/)).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    expect(screen.getByLabelText(/Old fees/)).toHaveFocus();
  });

  it("months that are not posted yet are listed with their fee, can be paid in advance and the amount is divided over them", async () => {
    const posted = { period: '2026-06', dueDate: '2026-06-10', due: 100000, isDue: true, isOverdue: true, items: [{ head: 'tuition', due: 100000 }] }; // prettier-ignore
    const next = (period) => ({
      period,
      dueDate: `${period}-10`,
      amountPaise: 100000,
    });
    api.mockImplementation(async (url) => {
      if (String(url).startsWith("/api/students?")) return { rows: [student] };
      return dues({
        remaining: { tuition: 100000, old_fees: 0 },
        instalments: [posted],
        upcoming: ["2026-07", "2026-08", "2026-09"].map(next),
      });
    });
    show();
    await pickStudent();
    const tuition = await screen.findByLabelText(/Tuition fees/);
    expect(screen.getByText(/Pending ₹4,000/)).toBeInTheDocument(); // 1 posted + 3 coming months
    await userEvent.clear(tuition);
    await userEvent.type(tuition, "2500");
    expect(screen.queryByText(/More than pending/)).toBeNull();
    expect(screen.getByText("Jun 2026").closest("tr")).toHaveTextContent(
      "₹1,000₹1,000₹0",
    );
    expect(screen.getByText("Jul 2026").closest("tr")).toHaveTextContent(
      "₹1,000₹1,000₹0",
    );
    expect(screen.getByText("Aug 2026").closest("tr")).toHaveTextContent(
      "₹1,000₹500₹500",
    );
    expect(screen.getByText("Sep 2026").closest("tr")).toHaveTextContent(
      "₹1,000-₹1,000",
    );
  });

  it("the school's own fee head gets its own box and is sent as extra", async () => {
    api.mockImplementation(async (url, opts) => {
      if (String(url).startsWith("/api/students?")) return { rows: [student] };
      if (String(url).includes("/dues"))
        return dues({
          remaining: { tuition: 100000, x_lab: 20000 },
          customHeads: [{ key: "x_lab", label: "Lab Fee", active: true }],
          instalments: [
            {
              period: "2026-06",
              dueDate: "2026-06-15",
              due: 120000,
              isDue: true,
              isOverdue: false,
              items: [
                {
                  head: "tuition",
                  due: 100000,
                  amount: 100000,
                  paid: 0,
                  concession: 0,
                },
                {
                  head: "x_lab",
                  due: 20000,
                  amount: 20000,
                  paid: 0,
                  concession: 0,
                },
              ],
            },
          ],
        });
      if (url === "/api/receipts")
        return { id: "r1", number: "S-FY2026-27/0001" };
      throw new Error(`unexpected ${url} ${opts?.method}`);
    });
    show();
    await pickStudent();
    // Both boxes start with what is due today, so the total is tuition + lab fee.
    expect(await screen.findByLabelText(/Lab Fee/)).toHaveValue("200");
    expect(screen.getByText("Total to collect: ₹1,200")).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: /Collect ₹1,200/ }),
    );
    expect(await screen.findByText("Receipt page")).toBeInTheDocument();
    const post = api.mock.calls.find((c) => c[0] === "/api/receipts");
    expect(post[1].body.input.newPaise).toBe(100000);
    expect(post[1].body.input.extra).toEqual({ x_lab: 20000 });
  });

  it("a renamed tuition head shows its new name on the amount box", async () => {
    api.mockImplementation(async (url) => {
      if (String(url).startsWith("/api/students?")) return { rows: [student] };
      return dues({
        headLabels: {
          tuition: "Monthly Fee",
          transport: "Transport Fees",
          admission: "Admission Fees",
          form: "Form Fees",
        },
      });
    });
    show();
    await pickStudent();
    expect(await screen.findByLabelText(/Monthly Fee/)).toBeInTheDocument();
    expect(screen.queryByLabelText(/Tuition fees/)).toBeNull();
  });

  it("a custom head cannot be paid for more than is pending", async () => {
    api.mockImplementation(async (url) => {
      if (String(url).startsWith("/api/students?")) return { rows: [student] };
      return dues({
        remaining: { tuition: 100000, x_lab: 20000 },
        customHeads: [{ key: "x_lab", label: "Lab Fee", active: true }],
      });
    });
    show();
    await pickStudent();
    const box = await screen.findByLabelText(/Lab Fee/);
    await userEvent.clear(box);
    await userEvent.type(box, "500");
    expect(await screen.findByText(/More than pending/)).toBeInTheDocument();
  });

  describe("late fee", () => {
    const late = {
      totalPaise: 5000,
      items: [{ period: "2026-06", dueDate: "2026-06-10", amountPaise: 5000 }],
    };
    const serve = () =>
      api.mockImplementation(async (url) =>
        String(url).startsWith("/api/students?")
          ? { rows: [student] }
          : url === "/api/receipts"
            ? { id: "r1", number: "S-FY2026-27/0001" }
            : dues({ lateFees: late }),
      );

    it("is shown with its months, added to the total once fees are being paid", async () => {
      serve();
      show();
      await pickStudent();
      const box = await screen.findByRole("group", { name: "Late fee" });
      expect(box).toHaveTextContent("₹50");
      expect(box).toHaveTextContent("June 2026");
      expect(box).toHaveTextContent("added when you collect");
      await userEvent.type(screen.getByLabelText(/Tuition fees/), "1000");
      expect(screen.getByText("Total to collect: ₹1,050")).toBeInTheDocument();
    });
    it("a waiver needs a valid reason, lowers the total and is sent to the server", async () => {
      serve();
      show();
      await pickStudent();
      await userEvent.type(
        await screen.findByLabelText(/Tuition fees/),
        "1000",
      );
      await userEvent.type(screen.getByLabelText("Waive (₹)"), "50");
      expect(screen.getByText("Total to collect: ₹1,000")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /Collect/ })).toBeDisabled();
      await userEvent.type(
        screen.getByLabelText("Reason for waiver"),
        "Father is ill",
      );
      await userEvent.click(
        screen.getByRole("button", { name: /Collect ₹1,000/ }),
      );
      await screen.findByText("Receipt page");
      const post = api.mock.calls.find((c) => c[0] === "/api/receipts");
      expect(post[1].body.input).toMatchObject({
        newPaise: 100000,
        lateFeeWaivePaise: 5000,
        lateFeeRemark: "Father is ill",
      });
    });
    it("cannot waive more than the late fee", async () => {
      serve();
      show();
      await pickStudent();
      await userEvent.type(
        await screen.findByLabelText(/Tuition fees/),
        "1000",
      );
      await userEvent.type(screen.getByLabelText("Waive (₹)"), "51");
      expect(
        await screen.findByText(/More than the late fee/),
      ).toBeInTheDocument();
    });
    it("is not sent when nothing is waived", async () => {
      serve();
      show();
      await pickStudent();
      await userEvent.type(
        await screen.findByLabelText(/Tuition fees/),
        "1000",
      );
      await userEvent.click(
        screen.getByRole("button", { name: /Collect ₹1,050/ }),
      );
      await screen.findByText("Receipt page");
      const post = api.mock.calls.find((c) => c[0] === "/api/receipts");
      expect(post[1].body.input.lateFeeWaivePaise).toBeUndefined();
    });
  });

  it("with no late fee owed there is no late fee box: Total to collect is exactly what the Collect button charges", async () => {
    api.mockImplementation(async (url) =>
      String(url).startsWith("/api/students?") ? { rows: [student] } : dues(),
    );
    show();
    await pickStudent();
    await userEvent.type(await screen.findByLabelText(/Tuition fees/), "750");
    expect(screen.getByText("Total to collect: ₹750")).toBeInTheDocument();
    expect(screen.queryByLabelText(/Late fee/)).toBeNull();
    expect(
      screen.getByRole("button", { name: /Collect ₹750/ }),
    ).toBeInTheDocument();
  });

  it("shows the server message when the payment is refused", async () => {
    api.mockImplementation(async (url) => {
      if (String(url).startsWith("/api/students?")) return { rows: [student] };
      if (String(url).includes("/dues")) return dues();
      throw Object.assign(new Error("Old fees are still pending."), {
        status: 422,
        fields: {},
      });
    });
    show();
    await pickStudent();
    await userEvent.type(await screen.findByLabelText(/Tuition fees/), "1000");
    await userEvent.click(
      screen.getByRole("button", { name: /Collect ₹1,000/ }),
    );
    expect(
      await screen.findByText(/Old fees are still pending/),
    ).toBeInTheDocument();
  });
  it("cash: shows change when the parent pays more and blocks Collect when less is given", async () => {
    api.mockImplementation(async (url) =>
      String(url).startsWith("/api/students?") ? { rows: [student] } : dues(),
    );
    show();
    await pickStudent();
    await userEvent.type(await screen.findByLabelText(/Tuition fees/), "1000");
    const cash = screen.getByLabelText(/Cash amount/);
    await userEvent.clear(cash);
    await userEvent.type(cash, "1500");
    expect(screen.getByText(/Change to return: ₹500/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Collect/ })).toBeEnabled();
    await userEvent.clear(cash);
    await userEvent.type(cash, "800");
    expect(screen.getByText(/₹200 still missing/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Collect/ })).toBeDisabled();
  });

  it('school shows only the 10 session months, June to March; passed months with no fee say "No fee posted"', async () => {
    api.mockImplementation(async (url) =>
      String(url).startsWith("/api/students?")
        ? { rows: [student] }
        : dues({ asOf: "2026-11-06" }),
    );
    show();
    await pickStudent();
    await screen.findByLabelText(/Tuition fees/);
    expect(screen.getByText("Jun 2026")).toBeInTheDocument();
    expect(screen.getByText("Mar 2027")).toBeInTheDocument();
    expect(screen.queryByText("Apr 2026")).toBeNull(); // April and May are not fee months
    expect(screen.queryByText("May 2026")).toBeNull();
    expect(screen.getAllByText("No fee posted")).toHaveLength(4); // Jul-Oct
    expect(screen.getAllByText("Not due yet")).toHaveLength(5); // Nov-Mar
  });

  it('transport shows the 10 session months; months with no fee posted are "Not due yet"', async () => {
    api.mockImplementation(async (url) =>
      String(url).startsWith("/api/students?")
        ? { rows: [student] }
        : dues({
            kind: "transport",
            remaining: { transport: 50000 },
            instalments: [
              {
                period: "2026-06",
                dueDate: "2026-06-15",
                due: 50000,
                isDue: true,
                isOverdue: false,
              },
            ],
          }),
    );
    show();
    await pickStudent();
    await userEvent.click(
      await screen.findByRole("tab", { name: "Transport Fees" }),
    );
    await screen.findByLabelText(/Transport fees \(₹\)/);
    expect(screen.queryByText("Apr 2026")).toBeNull();
    expect(screen.getByText("Mar 2027")).toBeInTheDocument();
    expect(screen.getAllByText("Not due yet")).toHaveLength(9); // Jul-Mar
  });
});
