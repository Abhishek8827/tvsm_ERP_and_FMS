import { canWith } from "@erp/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "../components/ui";
import { PayrollReview } from "./PayrollReview";

vi.mock("../api/client", () => ({ api: vi.fn() }));
vi.mock("../auth/AuthContext", () => ({
  useAuth: () => ({
    role: mockRole,
    canDo: (p) => canWith(mockRole, p, []),
  }),
}));
vi.mock("../lib/printHtml", () => ({
  printHtml: vi.fn(() => Promise.resolve()),
}));
vi.mock("../lib/saveFile", () => ({ saveBlob: vi.fn() }));
import { printHtml } from "../lib/printHtml";
import { saveBlob } from "../lib/saveFile";
let mockRole = "admin";
import { api } from "../api/client";

const summary = (o = {}) => ({
  daysInMonth: 31, offDays: 4, fullDays: 25, halfDays: 1, absentDays: 1, leaveDays: 0, sandwichDays: 0,
  lcCount: 2, lcDeductionDays: 0.5, deductionDays: 2, grossPaise: 3000000, earnedPaise: 2806500,
  esiPaise: 21100, netPaise: 2785400, clAvailable: 7, clUsed: 1, clRemaining: 6, paperLateDays: 0,
  clEncashPaise: 0, advancesPaise: 0, extrasPaise: 0, approvedLeaveDays: 1, ...o,
}); // prettier-ignore
const row = (o = {}) => ({
  employeeId: "e1", empCode: "2", name: "Sunita Verma", group: "teaching", problem: null, warnings: [],
  summary: summary(),
  days: [{ day: 1, date: "2026-10-01", in: "08:05", out: "14:30", eTime: "P", kind: "lc", note: "Late coming (LC 1)" }],
  entries: [], ...o,
}); // prettier-ignore
const data = (o = {}) => ({
  month: "2026-10", hasAttendance: true, finalized: false, blockers: [], settingsSource: "saved", rows: [row()],
  totals: { employees: 1, grossPaise: 3000000, earnedPaise: 2806500, esiPaise: 21100, netPaise: 2785400, withoutSalary: 0 }, ...o,
}); // prettier-ignore
function show() {
  return render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <ToastProvider>
        <PayrollReview month="2026-10" />
      </ToastProvider>
    </QueryClientProvider>,
  );
}
beforeEach(() => {
  api.mockReset();
  printHtml.mockClear();
  saveBlob.mockClear();
  mockRole = "admin";
});

describe("Payroll review", () => {
  it("shows a loading state, then the summary and totals", async () => {
    api.mockResolvedValue(data());
    show();
    expect(screen.getByText(/Working out the month/)).toBeInTheDocument();
    expect(await screen.findByText("Sunita Verma")).toBeInTheDocument();
    expect(screen.getByText("Net payable")).toBeInTheDocument();
    expect(screen.getAllByText("₹27,854.00").length).toBeGreaterThan(0);
    expect(screen.getByText(/nothing is saved/i)).toBeInTheDocument();
  });
  it("tells the Admin to upload attendance first when there is none", async () => {
    api.mockResolvedValue({ month: "2026-10", hasAttendance: false });
    show();
    expect(
      await screen.findByText("No attendance saved for this month"),
    ).toBeInTheDocument();
  });
  it("shows an error with a retry", async () => {
    api.mockRejectedValue(new Error("Server down"));
    show();
    expect(await screen.findByText("Server down")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Try again" }),
    ).toBeInTheDocument();
  });
  it("opens the day-by-day table and the notes of one person", async () => {
    api.mockResolvedValue(
      data({ rows: [row({ warnings: ["Joined this month: check."] })] }),
    );
    show();
    await userEvent.click(
      await screen.findByRole("button", { name: "Sunita Verma" }),
    );
    expect(screen.getByText("Late coming (LC 1)")).toBeInTheDocument();
    expect(screen.getByText("Joined this month: check.")).toBeInTheDocument();
    expect(screen.getByText("Late (LC)")).toBeInTheDocument();
  });
  it("shows CL, advances, extras and the entries of one person when opened", async () => {
    const r = row({
      summary: summary({
        advancesPaise: 100000,
        extrasPaise: 50000,
        paperLateDays: 1,
      }),
      entries: [
        {
          id: "n1",
          type: "advance",
          date: null,
          amountPaise: 100000,
          note: "Festival",
          paperLate: false,
        },
      ],
    });
    api.mockResolvedValue(data({ rows: [r] }));
    show();
    await userEvent.click(
      await screen.findByRole("button", { name: "Sunita Verma" }),
    );
    expect(
      screen.getByText(/CL: 7 available, 1 used, 6 left/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Signed paper late: 1 extra day/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Advance deduction ₹1,000.00: Festival/),
    ).toBeInTheDocument();
  });
  it("shows the adjustment column (extras plus CL payout minus advances)", async () => {
    api.mockResolvedValue(
      data({
        rows: [
          row({
            summary: summary({ advancesPaise: 100000, extrasPaise: 150000 }),
          }),
        ],
      }),
    );
    show();
    expect(await screen.findByText("₹500.00")).toBeInTheDocument();
  });
  it("warns that holidays are missing when the settings are not saved", async () => {
    api.mockResolvedValue(data({ settingsSource: "default" }));
    show();
    expect(
      await screen.findByText(/holidays will be counted as absences/),
    ).toBeInTheDocument();
  });
  it("shows blank money and a warning count for an employee with no salary line", async () => {
    const r = row({
      warnings: ["No salary line"],
      summary: summary({
        grossPaise: null,
        earnedPaise: null,
        esiPaise: null,
        netPaise: null,
      }),
    });
    api.mockResolvedValue(
      data({ rows: [r], totals: { ...data().totals, withoutSalary: 1 } }),
    );
    show();
    expect(
      await screen.findByText(/1 employee\(s\) have no salary line/),
    ).toBeInTheDocument();
    expect(screen.getByText("1 note")).toBeInTheDocument();
  });
  it("filters by group", async () => {
    api.mockResolvedValue(
      data({
        rows: [
          row(),
          row({ employeeId: "e2", name: "Ramesh", group: "non_teaching" }),
        ],
      }),
    );
    show();
    await screen.findByText("Ramesh");
    await userEvent.selectOptions(screen.getByLabelText("Group"), "teaching");
    expect(screen.queryByText("Ramesh")).toBeNull();
    expect(screen.getByText("Sunita Verma")).toBeInTheDocument();
  });
  it("a record that no longer exists shows its problem instead of numbers", async () => {
    api.mockResolvedValue(
      data({
        rows: [
          row({
            summary: null,
            days: [],
            problem: "This employee record no longer exists.",
          }),
        ],
      }),
    );
    show();
    expect(
      await screen.findByText("This employee record no longer exists."),
    ).toBeInTheDocument();
  });
});

describe("Finalise, reopen, Excel and slips", () => {
  const post = (url) =>
    api.mock.calls.filter((c) => c[0] === url && c[1]?.method === "POST");
  const finalData = (o = {}) => data({ finalized: true, finalizedAt: "2026-11-05T05:00:00Z", finalizedByName: "Abhishek", rows: [row({ designation: "PRT", bankLast4: "9012" })], ...o }); // prettier-ignore

  it("Finalise asks first, then posts once", async () => {
    api.mockImplementation((u, o) =>
      o?.method === "POST"
        ? Promise.resolve({ finalized: true })
        : Promise.resolve(data()),
    );
    show();
    await userEvent.click(
      await screen.findByRole("button", { name: "Finalise month" }),
    );
    expect(post("/api/payroll/finalize")).toHaveLength(0);
    await userEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Finalise",
      }),
    );
    await waitFor(() => expect(post("/api/payroll/finalize")).toHaveLength(1));
    expect(post("/api/payroll/finalize")[0][1].body).toEqual({
      month: "2026-10",
    });
  });
  it("Finalise is disabled and the reasons are listed when something blocks it", async () => {
    api.mockResolvedValue(
      data({ blockers: ["3 Ramesh: no salary line for this month"] }),
    );
    show();
    expect(
      await screen.findByText(/Ramesh: no salary line/),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Finalise month" }),
    ).toBeDisabled();
  });
  it("a finalised month says so, has Excel, slips and Reopen, and no Finalise", async () => {
    api.mockResolvedValue(finalData());
    show();
    expect(
      await screen.findByText(/These numbers are frozen/),
    ).toBeInTheDocument();
    expect(screen.getByText("Finalised")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Finalise month" })).toBeNull();
    expect(
      screen.getByRole("button", { name: "Download Excel" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Print all salary slips" }),
    ).toBeInTheDocument();
  });
  it("Excel downloads the file", async () => {
    api.mockImplementation((u, o) =>
      o?.blob ? Promise.resolve(new Blob(["x"])) : Promise.resolve(finalData()),
    );
    show();
    await userEvent.click(
      await screen.findByRole("button", { name: "Download Excel" }),
    );
    await waitFor(() => expect(saveBlob).toHaveBeenCalled());
    expect(saveBlob.mock.calls[0][1]).toBe("payroll-2026-10.xlsx");
  });
  it("prints all slips, and one slip from a person's details", async () => {
    api.mockResolvedValue(finalData());
    show();
    await userEvent.click(
      await screen.findByRole("button", { name: "Print all salary slips" }),
    );
    await waitFor(() => expect(printHtml).toHaveBeenCalledTimes(1));
    expect(printHtml.mock.calls[0][0].html).toContain(
      "Salary Slip - October 2026",
    );
    await userEvent.click(screen.getByRole("button", { name: "Sunita Verma" }));
    await userEvent.click(
      screen.getByRole("button", { name: "Print salary slip" }),
    );
    await waitFor(() => expect(printHtml).toHaveBeenCalledTimes(2));
    expect(printHtml.mock.calls[1][0].html).toContain("XXXXXX9012");
  });
  it("Reopen needs a reason", async () => {
    api.mockImplementation((u, o) =>
      o?.method === "POST"
        ? Promise.resolve({ finalized: false })
        : Promise.resolve(finalData()),
    );
    show();
    await userEvent.click(
      await screen.findByRole("button", { name: "Reopen month" }),
    );
    const dlg = screen.getByRole("dialog");
    expect(within(dlg).getByRole("button", { name: "Reopen" })).toBeDisabled();
    await userEvent.type(
      within(dlg).getByLabelText("Reason (required)"),
      "Fix leave",
    );
    await userEvent.click(within(dlg).getByRole("button", { name: "Reopen" }));
    await waitFor(() => expect(post("/api/payroll/reopen")).toHaveLength(1));
    expect(post("/api/payroll/reopen")[0][1].body).toEqual({
      month: "2026-10",
      reason: "Fix leave",
    });
  });
  it("the Principal can download Excel but cannot finalise, reopen or print slips", async () => {
    mockRole = "principal";
    api.mockResolvedValue(finalData());
    show();
    await screen.findByText(/frozen/);
    expect(
      screen.getByRole("button", { name: "Download Excel" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Reopen month" })).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Print all salary slips" }),
    ).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Sunita Verma" }));
    expect(
      screen.queryByRole("button", { name: "Print salary slip" }),
    ).toBeNull();
  });
  it("the Accountant can finalise, export and print slips, but cannot reopen", async () => {
    mockRole = "accountant";
    api.mockResolvedValue(finalData());
    show();
    await screen.findByText(/frozen/);
    expect(
      screen.getByRole("button", { name: "Download Excel" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Print all salary slips" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Reopen month" })).toBeNull();
  });
  it("the Accountant sees Finalise month on an open month", async () => {
    mockRole = "accountant";
    api.mockResolvedValue(data());
    show();
    expect(
      await screen.findByRole("button", { name: "Finalise month" }),
    ).toBeInTheDocument();
  });
  it("the Principal sees no Finalise button on an open month", async () => {
    mockRole = "principal";
    api.mockResolvedValue(data());
    show();
    await screen.findByText("Not finalised");
    expect(screen.queryByRole("button", { name: "Finalise month" })).toBeNull();
  });
  it("a failed finalise shows the server's reason", async () => {
    api.mockImplementation((u, o) =>
      o?.method === "POST"
        ? Promise.reject(new Error("Fix these before finalising"))
        : Promise.resolve(data()),
    );
    show();
    await userEvent.click(
      await screen.findByRole("button", { name: "Finalise month" }),
    );
    await userEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Finalise",
      }),
    );
    expect(
      await screen.findByText("Fix these before finalising"),
    ).toBeInTheDocument();
  });
});
