import { canWith } from "@erp/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "../components/ui";
import { PayrollEntries } from "./PayrollEntries";

vi.mock("../api/client", () => ({ api: vi.fn() }));
vi.mock("../auth/AuthContext", () => ({
  useAuth: () => ({
    role: mockRole,
    canDo: (p) => canWith(mockRole, p, []),
  }),
}));
import { api } from "../api/client";

let mockRole = "admin";
let entriesData;
const entry = (o = {}) => ({
  id: "n1", employeeId: "e2", employeeName: "Sunita", empCode: "2", type: "leave", date: "2026-10-01",
  amountPaise: null, note: "", paperLate: false, ...o,
}); // prettier-ignore
const base = (o = {}) => ({
  month: "2026-10", locked: false, employees: [{ id: "e2", empCode: "2", name: "Sunita" }], entries: [], ...o,
}); // prettier-ignore
function route(url, opts = {}) {
  if (url.startsWith("/api/payroll/entries") && !opts.method)
    return Promise.resolve(entriesData);
  if (url.startsWith("/api/payroll/cl-opening") && !opts.method) return Promise.resolve({ session: "2026-27", openings: [{ employeeId: "e2", openingDays: 2 }] }); // prettier-ignore
  return Promise.resolve({});
}
const callsTo = (method) =>
  api.mock.calls.filter((c) => c[1]?.method === method);
function show() {
  return render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <ToastProvider>
        <PayrollEntries month="2026-10" />
      </ToastProvider>
    </QueryClientProvider>,
  );
}
beforeEach(() => {
  api.mockReset();
  mockRole = "admin";
  entriesData = base();
  api.mockImplementation(route);
});

describe("Leave & extras", () => {
  it("shows an empty state, and the opening CL of the session", async () => {
    show();
    expect(await screen.findByText("No entries yet")).toBeInTheDocument();
    expect(await screen.findByText("Sunita: 2 day(s)")).toBeInTheDocument();
    expect(screen.getByText(/start of 2026-27/)).toBeInTheDocument();
  });
  it("shows an error with retry", async () => {
    api.mockRejectedValue(new Error("Server down"));
    show();
    expect(await screen.findByText("Server down")).toBeInTheDocument();
  });
  it("adds approved leave with the paper-late tick", async () => {
    show();
    await userEvent.selectOptions(
      await screen.findByLabelText("Employee"),
      "e2",
    );
    await userEvent.type(screen.getByLabelText("Date"), "2026-10-01");
    await userEvent.click(screen.getByLabelText(/Signed paper came late/));
    await userEvent.click(screen.getByRole("button", { name: "Add entry" }));
    await waitFor(() => expect(callsTo("POST")).toHaveLength(1));
    expect(callsTo("POST")[0][1].body).toEqual({ month: "2026-10", employeeId: "e2", type: "leave", note: "", date: "2026-10-01", paperLate: true }); // prettier-ignore
  });
  it("adds an advance in paise and needs an amount and a note", async () => {
    show();
    await userEvent.selectOptions(
      await screen.findByLabelText("Employee"),
      "e2",
    );
    await userEvent.selectOptions(screen.getByLabelText("Type"), "advance");
    await userEvent.click(screen.getByRole("button", { name: "Add entry" }));
    expect(await screen.findByText("Enter an amount")).toBeInTheDocument();
    expect(screen.getByText("Please write a short note")).toBeInTheDocument();
    expect(callsTo("POST")).toHaveLength(0);
    await userEvent.type(screen.getByLabelText("Amount (₹)"), "1500.50");
    await userEvent.type(screen.getByLabelText("Note"), "Festival advance");
    await userEvent.click(screen.getByRole("button", { name: "Add entry" }));
    await waitFor(() => expect(callsTo("POST")).toHaveLength(1));
    expect(callsTo("POST")[0][1].body).toMatchObject({ type: "advance", amountPaise: 150050, note: "Festival advance" }); // prettier-ignore
  });
  it("shows the server's message and field error when it refuses", async () => {
    api.mockImplementation((u, o) =>
      o?.method === "POST"
        ? Promise.reject(Object.assign(new Error("This day is already entered for this employee."), { fields: { date: "Already entered" } })) // prettier-ignore
        : route(u, o),
    );
    show();
    await userEvent.selectOptions(
      await screen.findByLabelText("Employee"),
      "e2",
    );
    await userEvent.type(screen.getByLabelText("Date"), "2026-10-01");
    await userEvent.click(screen.getByRole("button", { name: "Add entry" }));
    expect(
      await screen.findByText("This day is already entered for this employee."),
    ).toBeInTheDocument();
    expect(screen.getByText("Already entered")).toBeInTheDocument();
  });
  it("lists entries and removes one only after confirming", async () => {
    entriesData = base({
      entries: [
        entry(),
        entry({
          id: "n2",
          type: "extra",
          date: null,
          amountPaise: 100000,
          note: "Exam duty",
        }),
      ],
    });
    show();
    expect(await screen.findByText("Exam duty")).toBeInTheDocument();
    expect(screen.getByText("₹1,000.00")).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "Remove Sunita Extra (add)" }),
    );
    expect(callsTo("DELETE")).toHaveLength(0);
    await userEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Remove",
      }),
    );
    await waitFor(() => expect(callsTo("DELETE")).toHaveLength(1));
    expect(callsTo("DELETE")[0][0]).toBe("/api/payroll/entries/n2");
  });
  it("saves an opening CL balance in whole days", async () => {
    show();
    await userEvent.selectOptions(
      await screen.findByLabelText("Employee (CL)"),
      "e2",
    );
    await userEvent.type(screen.getByLabelText("Opening CL (days)"), "1.5");
    await userEvent.click(
      screen.getByRole("button", { name: "Save opening CL" }),
    );
    expect(
      await screen.findByText("Enter whole days, like 3"),
    ).toBeInTheDocument();
    await userEvent.clear(screen.getByLabelText("Opening CL (days)"));
    await userEvent.type(screen.getByLabelText("Opening CL (days)"), "3");
    await userEvent.click(
      screen.getByRole("button", { name: "Save opening CL" }),
    );
    await waitFor(() => expect(callsTo("PUT")).toHaveLength(1));
    expect(callsTo("PUT")[0]).toEqual([
      "/api/payroll/cl-opening/e2?session=2026-27",
      { method: "PUT", body: { days: 3 } },
    ]);
  });
  it("the Principal only looks: no form, no remove, no opening form", async () => {
    mockRole = "principal";
    entriesData = base({ entries: [entry()] });
    show();
    await screen.findByText("Sunita (2)");
    expect(screen.queryByRole("button", { name: "Add entry" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Remove/ })).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Save opening CL" }),
    ).toBeNull();
  });
  it("a finalised month hides the form and the remove buttons", async () => {
    entriesData = base({ locked: true, entries: [entry()] });
    show();
    expect(await screen.findByText(/finalised/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add entry" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Remove/ })).toBeNull();
  });
});
