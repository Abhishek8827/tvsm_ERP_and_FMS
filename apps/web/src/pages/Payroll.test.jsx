import { istDateString } from "@erp/shared";
import { canWith } from "@erp/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defaultTimings } from "@erp/shared";
import { ToastProvider } from "../components/ui";
import { Payroll } from "./Payroll";

vi.mock("../api/client", () => ({ api: vi.fn() }));
vi.mock("../auth/AuthContext", () => ({
  useAuth: () => ({
    role: mockRole,
    canDo: (p) => canWith(mockRole, p, []),
  }),
}));
import { api } from "../api/client";

let mockRole = "admin";
const settings = (o = {}) => ({
  month: "2026-10", source: "default", timings: defaultTimings(), holidays: [],
  relaxationDays: [], missedPunchRelaxationDays: [], updatedAt: null, updatedByName: null, ...o,
}); // prettier-ignore
const row = (o = {}) => ({
  empCode: "0002", name: "Sunita", match: { employeeId: "e2", name: "Sunita Verma", group: "teaching", status: "active" },
  matchProblem: null, header: { present: 20 }, punchedDays: 20, warnings: [], days: [], ...o,
}); // prettier-ignore
const preview = (o = {}) => ({
  month: "2026-10", canCommit: true, problems: [], rows: [row()], notInFile: [],
  alreadySaved: false, sameFile: false, locked: false, saved: false, ...o,
}); // prettier-ignore
let attendance;
function route(url, opts = {}) {
  if (url.startsWith("/api/payroll/settings") && !opts.method)
    return Promise.resolve(settings());
  if (url.startsWith("/api/payroll/attendance") && !opts.method)
    return Promise.resolve(attendance);
  return Promise.reject(new Error("unexpected " + url));
}
function show() {
  return render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <ToastProvider>
        <Payroll />
      </ToastProvider>
    </QueryClientProvider>,
  );
}
const pdf = () => new File(["x"], "oct.pdf", { type: "application/pdf" });

beforeEach(() => {
  api.mockReset();
  mockRole = "admin";
  attendance = { month: "2026-10", saved: false };
  api.mockImplementation(route);
});

describe("Monthly settings", () => {
  it("shows the standard timings for all five groups", async () => {
    show();
    expect(
      await screen.findByText(/Showing the standard timings/),
    ).toBeInTheDocument();
    for (const g of [
      "Principal",
      "Teachers",
      "Admin",
      "Non-teaching",
      "Part-time",
    ])
      expect(screen.getByLabelText(`${g}: Reporting time`)).toHaveValue(
        "07:50",
      );
  });
  it("saves what was typed, with numbers as numbers", async () => {
    show();
    const grace = await screen.findByLabelText("Teachers: LC grace (min)");
    await userEvent.clear(grace);
    await userEvent.type(grace, "15");
    await userEvent.click(screen.getByRole("button", { name: "Add holiday" }));
    await userEvent.type(screen.getByLabelText("Holiday name"), "Diwali");
    api.mockImplementation((u, o) =>
      o?.method === "PUT"
        ? Promise.resolve(settings({ source: "saved" }))
        : route(u, o),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Save settings" }),
    );
    await waitFor(() =>
      expect(api.mock.calls.some((c) => c[1]?.method === "PUT")).toBe(true),
    );
    const put = api.mock.calls.find((c) => c[1]?.method === "PUT");
    expect(put[0]).toBe(
      "/api/payroll/settings/" + istDateString(new Date()).slice(0, 7), // India time, like the page
    );
    expect(put[1].body.timings.teaching.lcGraceMinutes).toBe(15);
    expect(put[1].body.holidays).toEqual([{ date: "", name: "Diwali" }]);
  });
  it("shows the server's field errors next to the field", async () => {
    show();
    await screen.findByLabelText("Teachers: LC grace (min)");
    api.mockImplementation((u, o) =>
      o?.method === "PUT"
        ? Promise.reject(Object.assign(new Error("Some settings are invalid."), { fields: { "timings.teaching.leaveTime": "Teachers: Leaving time must be after reporting time" } })) // prettier-ignore
        : route(u, o),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Save settings" }),
    );
    expect(
      await screen.findByText(
        "Teachers: Leaving time must be after reporting time",
      ),
    ).toBeInTheDocument();
    expect(screen.getByText("Some settings are invalid.")).toBeInTheDocument();
  });
  it("shows an error with a retry when loading fails", async () => {
    api.mockRejectedValue(new Error("Server down"));
    show();
    expect(await screen.findByText("Server down")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Try again" }),
    ).toBeInTheDocument();
  });
  it("the Principal can only look: no save button, fields disabled", async () => {
    mockRole = "principal";
    show();
    expect(
      await screen.findByLabelText("Teachers: Reporting time"),
    ).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Save settings" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Add holiday" })).toBeNull();
  });
});

describe("Attendance", () => {
  const openTab = async () => {
    show();
    await userEvent.click(
      await screen.findByRole("tab", { name: "Attendance" }),
    );
  };
  it("says so when nothing is uploaded", async () => {
    await openTab();
    expect(
      await screen.findByText("No attendance uploaded for this month"),
    ).toBeInTheDocument();
  });
  it("shows the saved upload", async () => {
    attendance = { month: "2026-10", saved: true, fileName: "oct.pdf", uploadedAt: "2026-11-01T05:00:00Z", uploadedByName: "Abhishek", finalized: false, employees: [{}, {}] }; // prettier-ignore
    await openTab();
    expect(await screen.findByText("oct.pdf")).toBeInTheDocument();
    expect(screen.getByText(/by Abhishek/)).toBeInTheDocument();
  });
  it("checks the PDF first, then saves only when asked", async () => {
    await openTab();
    api.mockImplementation((u, o) => (o?.file ? Promise.resolve(u.includes("commit=true") ? { ...preview(), saved: true } : preview()) : route(u, o))); // prettier-ignore
    await userEvent.upload(
      await screen.findByLabelText("e-Time Office PDF"),
      pdf(),
    );
    expect(await screen.findByText("Sunita Verma")).toBeInTheDocument();
    expect(
      api.mock.calls.some((c) => String(c[0]).includes("commit=true")),
    ).toBe(false);
    await userEvent.click(
      screen.getByRole("button", { name: "Save attendance" }),
    );
    await waitFor(() =>
      expect(
        api.mock.calls.some((c) => String(c[0]).includes("commit=true")),
      ).toBe(true),
    );
    expect(
      String(
        api.mock.calls.find((c) => String(c[0]).includes("commit=true"))[0],
      ),
    ).toContain("fileName=oct.pdf");
  });
  it("problems are listed and Save is disabled", async () => {
    await openTab();
    api.mockImplementation((u, o) => (o?.file ? Promise.resolve(preview({ canCommit: false, problems: ["0099 Stranger: no employee has this e-Time code."], rows: [row({ match: null, matchProblem: "NOT_FOUND" })] })) : route(u, o))); // prettier-ignore
    await userEvent.upload(
      await screen.findByLabelText("e-Time Office PDF"),
      pdf(),
    );
    expect(
      await screen.findByText(/no employee has this e-Time code/),
    ).toBeInTheDocument();
    expect(screen.getByText("Not found")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Save attendance" }),
    ).toBeDisabled();
  });
  it("shows the server's message when the file cannot be read", async () => {
    await openTab();
    api.mockImplementation((u, o) =>
      o?.file
        ? Promise.reject(new Error("This file is not a readable PDF."))
        : route(u, o),
    );
    await userEvent.upload(
      await screen.findByLabelText("e-Time Office PDF"),
      pdf(),
    );
    expect(
      await screen.findByText("This file is not a readable PDF."),
    ).toBeInTheDocument();
  });
  it("replacing says so, and a finalised month blocks Save", async () => {
    await openTab();
    api.mockImplementation((u, o) =>
      o?.file
        ? Promise.resolve(preview({ alreadySaved: true, locked: true }))
        : route(u, o),
    );
    await userEvent.upload(
      await screen.findByLabelText("e-Time Office PDF"),
      pdf(),
    );
    expect(
      await screen.findByText(/finalised, so attendance cannot be replaced/),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Replace saved attendance" }),
    ).toBeDisabled();
  });
  it("the Principal sees no upload box", async () => {
    mockRole = "principal";
    await openTab();
    await screen.findByText("No attendance uploaded for this month");
    expect(screen.queryByLabelText("e-Time Office PDF")).toBeNull();
  });
});
