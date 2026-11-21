import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PayrollReview } from "./PayrollReview";

vi.mock("../api/client", () => ({ api: vi.fn() }));
import { api } from "../api/client";

const summary = (o = {}) => ({
  daysInMonth: 31, offDays: 4, fullDays: 25, halfDays: 1, absentDays: 1, leaveDays: 0, sandwichDays: 0,
  lcCount: 2, lcDeductionDays: 0.5, deductionDays: 2, grossPaise: 3000000, earnedPaise: 2806500,
  esiPaise: 21100, netPaise: 2785400, ...o,
}); // prettier-ignore
const row = (o = {}) => ({
  employeeId: "e1", empCode: "2", name: "Sunita Verma", group: "teaching", problem: null, warnings: [],
  summary: summary(),
  days: [{ day: 1, date: "2026-10-01", in: "08:05", out: "14:30", eTime: "P", kind: "lc", note: "Late coming (LC 1)" }],
  ...o,
}); // prettier-ignore
const data = (o = {}) => ({
  month: "2026-10", hasAttendance: true, finalized: false, settingsSource: "saved", rows: [row()],
  totals: { employees: 1, grossPaise: 3000000, earnedPaise: 2806500, esiPaise: 21100, netPaise: 2785400, withoutSalary: 0 }, ...o,
}); // prettier-ignore
function show() {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <PayrollReview month="2026-10" />
    </QueryClientProvider>,
  );
}
beforeEach(() => {
  api.mockReset();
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
    expect(await screen.findByText("No attendance saved for this month")).toBeInTheDocument();
  });
  it("shows an error with a retry", async () => {
    api.mockRejectedValue(new Error("Server down"));
    show();
    expect(await screen.findByText("Server down")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });
  it("opens the day-by-day table and the notes of one person", async () => {
    api.mockResolvedValue(data({ rows: [row({ warnings: ["Joined this month: check."] })] }));
    show();
    await userEvent.click(await screen.findByRole("button", { name: "Sunita Verma" }));
    expect(screen.getByText("Late coming (LC 1)")).toBeInTheDocument();
    expect(screen.getByText("Joined this month: check.")).toBeInTheDocument();
    expect(screen.getByText("Late (LC)")).toBeInTheDocument();
  });
  it("warns that holidays are missing when the settings are not saved", async () => {
    api.mockResolvedValue(data({ settingsSource: "default" }));
    show();
    expect(await screen.findByText(/holidays will be counted as absences/)).toBeInTheDocument();
  });
  it("shows blank money and a warning count for an employee with no salary line", async () => {
    const r = row({ warnings: ["No salary line"], summary: summary({ grossPaise: null, earnedPaise: null, esiPaise: null, netPaise: null }) });
    api.mockResolvedValue(data({ rows: [r], totals: { ...data().totals, withoutSalary: 1 } }));
    show();
    expect(await screen.findByText(/1 employee\(s\) have no salary line/)).toBeInTheDocument();
    expect(screen.getByText("1 note")).toBeInTheDocument();
  });
  it("filters by group", async () => {
    api.mockResolvedValue(data({ rows: [row(), row({ employeeId: "e2", name: "Ramesh", group: "non_teaching" })] }));
    show();
    await screen.findByText("Ramesh");
    await userEvent.selectOptions(screen.getByLabelText("Group"), "teaching");
    expect(screen.queryByText("Ramesh")).toBeNull();
    expect(screen.getByText("Sunita Verma")).toBeInTheDocument();
  });
  it("a record that no longer exists shows its problem instead of numbers", async () => {
    api.mockResolvedValue(data({ rows: [row({ summary: null, days: [], problem: "This employee record no longer exists." })] }));
    show();
    expect(await screen.findByText("This employee record no longer exists.")).toBeInTheDocument();
  });
});
