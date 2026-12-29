import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

let mockRole = "admin";
vi.mock("../auth/AuthContext", () => ({
  useAuth: () => ({ role: mockRole, user: { name: "T", role: mockRole } }),
}));
vi.mock("../api/client", () => ({ api: vi.fn() }));
import { api } from "../api/client";
import { Dashboard } from "./Dashboard";
import { FeeSummaryTables } from "./FeeSummaryTables";

const line = (o) => ({
  students: 29,
  oldPaise: 200000,
  receivablePaise: 22330000,
  paidPaise: 6800000,
  rebatePaise: 5082000,
  duesPaise: 10648000,
  duePct: 47.26,
  ...o,
});
const summary = {
  fy: '2026-27', month: '2026-10', status: 'active',
  months: ['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12', '2027-01', '2027-02', '2027-03'],
  school: { rows: [{ classKey: 'LKG', section: 'A', ...line() }], total: line({ students: 590 }) },
  bus: { rows: [], total: line({ students: 0, oldPaise: 0, receivablePaise: 0, paidPaise: 0, rebatePaise: 0, duesPaise: 0, duePct: null }) },
}; // prettier-ignore
const show = (ui) =>
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );

describe("Dashboard fee summary", () => {
  beforeEach(() => {
    api.mockReset();
    mockRole = "admin";
  });
  it("shows the School and Bus tables with class, section, dues and the Due % ", async () => {
    api.mockResolvedValue(summary);
    show(<FeeSummaryTables />);
    const school = await screen.findByRole("region", {
      name: "SCHOOL FEES SUMMARY",
    });
    const row = within(school).getByRole("row", { name: /LKG/ });
    expect(within(row).getByText("A")).toBeInTheDocument();
    expect(within(row).getByText("₹1,06,480")).toBeInTheDocument();
    expect(within(row).getByText("47.26%")).toBeInTheDocument();
    expect(
      within(school).getByRole("row", { name: /Total/ }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("region", { name: "BUS FEES SUMMARY" }),
    ).toBeInTheDocument();
    expect(
      within(
        screen.getByRole("region", { name: "BUS FEES SUMMARY" }),
      ).getByText("No students to show."),
    ).toBeInTheDocument();
  });
  it("changing the month or the student type asks the server again", async () => {
    api.mockResolvedValue(summary);
    show(<FeeSummaryTables />);
    await screen.findByRole("region", { name: "SCHOOL FEES SUMMARY" });
    await userEvent.selectOptions(
      screen.getByLabelText("Select month"),
      "2026-08",
    );
    await vi.waitFor(() =>
      expect(api).toHaveBeenCalledWith(
        "/api/dashboard/fee-summary?status=active&month=2026-08",
      ),
    );
    await userEvent.selectOptions(screen.getByLabelText("Students"), "all");
    await vi.waitFor(() =>
      expect(api).toHaveBeenCalledWith(
        "/api/dashboard/fee-summary?status=all&month=2026-08",
      ),
    );
  });
  it("shows the server error with a retry", async () => {
    api.mockRejectedValue(new Error("Boom"));
    show(<FeeSummaryTables />);
    expect(await screen.findByText(/Boom/)).toBeInTheDocument();
  });
});

describe("Dashboard (Admin)", () => {
  const overview = {
    fy: '2026-27',
    funds: {
      cashPaise: 1000000,
      pettyPaise: 200000,
      banks: [
        { id: 'b1', name: 'IDFC', balancePaise: 5000000 },
        { id: 'b2', name: 'Kotak', balancePaise: 1500000 },
      ],
    },
    feesByKind: {
      school: { billedPaise: 1000000, paidPaise: 300000, rebatePaise: 50000, dueNowPaise: 650000, overduePaise: 400000, notYetDuePaise: 100000 },
      bus: { billedPaise: 200000, paidPaise: 50000, rebatePaise: 0, dueNowPaise: 150000, overduePaise: 90000, notYetDuePaise: 20000 },
    }, // prettier-ignore
    fees: { students: 10, billedPaise: 0, paidPaise: 0, rebatePaise: 0, dueNowPaise: 0, overduePaise: 0, outstandingPaise: 0 },
    noPlanStudents: 0,
    feePlan: null,
    classes: [],
    pending: { unlinkedPayers: 0 },
    cancelledToday: { count: 0, totalPaise: 0 },
    today: { paise: 0, count: 0 },
  }; // prettier-ignore
  beforeEach(() => {
    api.mockReset();
    mockRole = "admin";
    api.mockImplementation(async (url) => {
      if (url === "/api/dashboard/overview") return overview;
      if (String(url).startsWith('/api/dashboard/class-strength'))
        return String(url).endsWith('inactive')
          ? { status: 'inactive', rows: [{ classKey: '5', students: 2 }], totalStudents: 2 }
          : { status: 'active', rows: [{ classKey: 'LKG', students: 31 }, { classKey: '1', students: 40 }], totalStudents: 71 }; // prettier-ignore
      if (url === "/api/dashboard/collection")
        return {
          date: "2026-11-07",
          school: {
            cashPaise: 500000,
            onlinePaise: 250000,
            totalPaise: 750000,
            receipts: 4,
          },
          bus: {
            cashPaise: 100000,
            onlinePaise: 50000,
            totalPaise: 150000,
            receipts: 2,
          },
          overall: {
            cashPaise: 600000,
            onlinePaise: 300000,
            totalPaise: 900000,
            receipts: 6,
          },
        };
      if (url === "/api/health") return { status: "ok", db: "connected" };
      return {};
    });
  });
  it("B9: warns while an older year is not closed", async () => {
    const usual = api.getMockImplementation();
    api.mockImplementation(async (url) =>
      url === "/api/dashboard/overview"
        ? { ...overview, unclosedYears: ["2025-26"] }
        : usual(url),
    );
    show(<Dashboard />);
    expect(
      await screen.findByText(/2025-26 is not closed/),
    ).toBeInTheDocument();
  });

  it("the Admin sees how many receipts were cancelled today and how much, linked to the cancelled list", async () => {
    const usual = api.getMockImplementation();
    api.mockImplementation(async (url) =>
      url === "/api/dashboard/overview"
        ? { ...overview, cancelledToday: { count: 2, totalPaise: 350000 } }
        : usual(url),
    );
    show(<Dashboard />);
    const row = (await screen.findByText("Receipts cancelled today")).closest(
      "a",
    );
    expect(row).toHaveAttribute("href", "/fees-receipts?status=cancelled");
    expect(row).toHaveTextContent("2");
    expect(row).toHaveTextContent("₹3,500");
  });

  it("the Admin sees which payroll month was finalised, by whom and when", async () => {
    const usual = api.getMockImplementation();
    api.mockImplementation(async (url) =>
      url === "/api/dashboard/overview"
        ? {
            ...overview,
            payroll: {
              month: "2026-11",
              finalizedAt: "2026-12-01T05:00:00Z",
              finalizedByName: "Meena",
            },
          }
        : usual(url),
    );
    show(<Dashboard />);
    expect(
      await screen.findByText("2026-11 finalised by Meena on 01 Dec 2026"),
    ).toBeInTheDocument();
  });

  it("the AK mark is the page background now (see the shell), not a tile on the Dashboard", async () => {
    show(<Dashboard />);
    await screen.findByText("Funds");
    expect(screen.queryByRole("img", { name: "AK" })).toBeNull();
  });
  it("fees are in two rows, School then Bus, each with a vertical label, and billed - collected - rebate = due", async () => {
    show(<Dashboard />);
    const school = within(await screen.findByTestId("fees-school"));
    const bus = within(screen.getByTestId("fees-bus"));
    expect(
      screen.getAllByTestId(/^fees-/).map((n) => n.dataset.testid),
    ).toEqual(["fees-school", "fees-bus"]);
    expect(
      school.getByText("School: billed (till today)").nextSibling,
    ).toHaveTextContent("₹10,000");
    expect(
      school.getByText("School: due till today").nextSibling,
    ).toHaveTextContent("₹6,500"); // 10,000 - 3,000 - 500
    expect(bus.getByText("Bus: due till today").nextSibling).toHaveTextContent(
      "₹1,500",
    ); // 2,000 - 500
    expect(bus.getByText("Bus: not yet due").nextSibling).toHaveTextContent(
      "₹200",
    );
  });

  it("funds: each bank by name, then total cash + total online = total funds", async () => {
    show(<Dashboard />);
    expect(await screen.findByText("IDFC")).toBeInTheDocument();
    expect(screen.getByText("Kotak")).toBeInTheDocument();
    const totals = within(screen.getByTestId("funds-total"));
    expect(totals.getByText("Total cash").nextSibling).toHaveTextContent(
      "₹10,000",
    );
    expect(totals.getByText("Total online").nextSibling).toHaveTextContent(
      "₹65,000",
    );
    expect(totals.getByText("Total funds").nextSibling).toHaveTextContent(
      "₹75,000",
    );
    // Petty cash is its own fund: shown apart, never added into the total.
    expect(screen.getByText(/Petty cash/).closest("div")).toHaveTextContent(
      "₹2,000",
    );
  });
  it("Fee Collection card sits below Funds: School and Bus Cash/Online/Total, then the overall row, today total and receipts", async () => {
    show(<Dashboard />);
    const card = within(await screen.findByTestId("collection-card"));
    const school = within(card.getByTestId("coll-school"));
    expect(school.getByText("Cash").nextSibling).toHaveTextContent("₹5,000");
    expect(school.getByText("Online").nextSibling).toHaveTextContent("₹2,500");
    expect(school.getByText("Total").nextSibling).toHaveTextContent("₹7,500");
    const bus = within(card.getByTestId("coll-bus"));
    expect(bus.getByText("Total").nextSibling).toHaveTextContent("₹1,500");
    const all = within(card.getByTestId("coll-overall"));
    expect(all.getByText("Overall Cash").nextSibling).toHaveTextContent(
      "₹6,000",
    ); // 5,000 + 1,000
    expect(all.getByText("Overall Online").nextSibling).toHaveTextContent(
      "₹3,000",
    ); // 2,500 + 500
    expect(all.getByText("Grand Total").nextSibling).toHaveTextContent(
      "₹9,000",
    );
    expect(card.getByText(/receipts generated/).closest("p")).toHaveTextContent(
      "6 receipts",
    );
    // Order on the page: Funds first, then Fee Collection.
    const funds = screen.getByTestId("funds-total");
    expect(
      funds.compareDocumentPosition(screen.getByTestId("collection-card")),
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(screen.queryByText(/not part of Total funds/)).toBeNull();
  });
  it("the School / Bus fee summary tables are no longer on the Dashboard", async () => {
    show(<Dashboard />);
    await screen.findByText("IDFC");
    expect(screen.queryByText("SCHOOL FEES SUMMARY")).toBeNull();
    expect(
      api.mock.calls.some((c) => String(c[0]).includes("fee-summary")),
    ).toBe(false);
  });
  it("class strength shows active students and switches to inactive", async () => {
    show(<Dashboard />);
    expect(await screen.findByText("71 students")).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText("Show"), "inactive");
    expect(await screen.findByText("2 students")).toBeInTheDocument();
  });
});

describe("Dashboard (Cashier)", () => {
  const bucket = { billedPaise: 100000, paidPaise: 30000, rebatePaise: 0, dueNowPaise: 70000, overduePaise: 40000, notYetDuePaise: 10000 }; // prettier-ignore
  beforeEach(() => {
    api.mockReset();
    mockRole = "cashier";
    api.mockImplementation(async (url) => {
      if (url === "/api/dashboard/fee-totals")
        return {
          fy: "2026-27",
          feesByKind: { school: bucket, bus: bucket },
          noPlanStudents: 0,
        };
      if (String(url).startsWith("/api/dashboard/class-strength"))
        return {
          status: "active",
          rows: [{ classKey: "1", students: 40 }],
          totalStudents: 40,
        };
      if (url === "/api/dashboard/collection")
        return {
          date: "2026-11-08",
          school: {
            cashPaise: 500000,
            onlinePaise: 0,
            totalPaise: 500000,
            receipts: 2,
          },
          bus: {
            cashPaise: 0,
            onlinePaise: 100000,
            totalPaise: 100000,
            receipts: 1,
          },
          overall: {
            cashPaise: 500000,
            onlinePaise: 100000,
            totalPaise: 600000,
            receipts: 3,
          },
        };
      if (url === "/api/health") return { status: "ok", db: "connected" };
      throw new Error(`unexpected ${url}`);
    });
  });
  it("shows the same cards as the Admin: Fee Collection, Fees (School and Bus) and Class strength, and no funds", async () => {
    show(<Dashboard />);
    const card = within(await screen.findByTestId("collection-card"));
    expect(card.getByText("Grand Total").nextSibling).toHaveTextContent(
      "₹6,000",
    );
    expect(await screen.findByTestId("fees-school")).toBeInTheDocument();
    expect(screen.getByTestId("fees-bus")).toBeInTheDocument();
    expect(await screen.findByText("40 students")).toBeInTheDocument();
    expect(screen.queryByTestId("funds-total")).toBeNull();
    // One big button to the job done all day.
    expect(screen.getByRole("link", { name: /Collect Fees/ })).toHaveAttribute(
      "href",
      "/collect-fee",
    );
    // The Cashier never asks for the funds / approvals overview.
    expect(api.mock.calls.some((c) => c[0] === "/api/dashboard/overview")).toBe(
      false,
    );
  });
});
