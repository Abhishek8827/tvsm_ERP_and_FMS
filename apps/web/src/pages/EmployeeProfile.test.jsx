import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "../components/ui";
import { EmployeeProfile } from "./EmployeeProfile";

vi.mock("../api/client", () => ({ api: vi.fn() }));
let mockAccess = []; // the school's access switches that are ON
vi.mock("../auth/AuthContext", async () => {
  const { canWith } = await import("@erp/shared");
  return {
    useAuth: () => ({
      role: mockRole,
      canDo: (p) => canWith(mockRole, p, mockAccess),
    }),
  };
});
import { api } from "../api/client";

let mockRole = "admin";
let emp;
const base = () => ({
  id: "e1", empCode: "101", name: "Sunita Verma", fatherName: "R Verma", designation: "PRT", group: "teaching",
  joiningDate: "2024-07-01T00:00:00.000Z", esicApplies: true, phone: "9876543210",
  aadhaar: "123456789012", pan: "ABCDE1234F", bankAccount: "112233445566", ifsc: "SBIN0001234",
  documents: ["photo"], status: "active", leftAt: null, leftReason: null,
  salary: [
    { id: "s2", fromMonth: "2026-07", grossPaise: 2800000, reason: "Yearly increment", createdByName: "Admin" },
    { id: "s1", fromMonth: "2024-07", grossPaise: 2500000, reason: "Joining salary", createdByName: "Admin" },
  ],
}); // prettier-ignore
function show() {
  return render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <ToastProvider>
        <MemoryRouter initialEntries={["/employees/e1"]}>
          <Routes>
            <Route path="/employees/:id" element={<EmployeeProfile />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
}
const posts = () =>
  api.mock.calls.filter(
    (c) => c[1]?.method === "POST" || c[1]?.method === "PATCH",
  );

beforeEach(() => {
  mockAccess = [];
  mockRole = "admin";
  emp = base();
  api.mockReset();
  api.mockImplementation(async (url, o) => {
    if (o?.method === "POST" && String(url).endsWith("/leave"))
      emp = {
        ...emp,
        status: "left",
        leftReason: "resigned",
        leftAt: "2026-10-31T00:00:00.000Z",
      };
    if (o?.method === "POST" && String(url).endsWith("/reactivate")) emp = { ...emp, status: "active", leftReason: null, leftAt: null }; // prettier-ignore
    if (o?.method === "PATCH") emp = { ...emp, ...o.body };
    return emp;
  });
});

describe("Employee profile", () => {
  it("the Admin sees full Aadhaar, PAN and bank, the salary history newest first, and the controls", async () => {
    show();
    expect(await screen.findByText("Sunita Verma")).toBeInTheDocument();
    for (const t of ["123456789012", "ABCDE1234F", "112233445566", "SBIN0001234"]) expect(screen.getByText(t)).toBeInTheDocument(); // prettier-ignore
    const rows = screen.getAllByRole("row").slice(1);
    expect(rows[0]).toHaveTextContent("Jul 2026");
    expect(rows[0]).toHaveTextContent("₹28,000.00");
    expect(rows[0]).toHaveTextContent("Current");
    expect(rows[1]).toHaveTextContent("Jul 2024");
    expect(
      screen.getByRole("button", { name: "Add salary change" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Mark as left" }),
    ).toBeInTheDocument();
  });

  it("the Principal sees masked numbers, no bank, no buttons, and cannot tick documents", async () => {
    mockRole = "principal";
    emp = {
      ...base(),
      aadhaar: "XXXXXXXX9012",
      pan: "XXXXXX234F",
      bankAccount: undefined,
      ifsc: undefined,
    };
    show();
    await screen.findByText("Sunita Verma");
    expect(screen.getByText("XXXXXXXX9012")).toBeInTheDocument();
    expect(screen.queryByText("Bank account")).toBeNull();
    for (const n of ["Add salary change", "Mark as left", "Edit"]) expect(screen.queryByRole("button", { name: n }) ?? screen.queryByRole("link", { name: n })).toBeNull(); // prettier-ignore
    expect(screen.getByRole("checkbox", { name: "Photo" })).toBeDisabled();
    expect(screen.getByText("₹28,000.00")).toBeInTheDocument(); // can view the salary
  });

  it("adding a salary change sends paise, month and reason, then refreshes", async () => {
    show();
    await userEvent.click(
      await screen.findByRole("button", { name: "Add salary change" }),
    );
    const dlg = within(screen.getByRole("dialog"));
    await userEvent.click(dlg.getByRole("button", { name: "Save" }));
    expect(dlg.getByText("Enter the new monthly gross")).toBeInTheDocument();
    expect(dlg.getByText("Please give a reason")).toBeInTheDocument();
    expect(posts()).toHaveLength(0);
    await userEvent.type(dlg.getByLabelText("New monthly gross (₹)"), "30000");
    await userEvent.type(dlg.getByLabelText("Reason"), "Yearly increment");
    await userEvent.click(dlg.getByRole("button", { name: "Save" }));
    await vi.waitFor(() => expect(posts()).toHaveLength(1));
    const [url, o] = posts()[0];
    expect(url).toBe("/api/employees/e1/salary");
    expect(o.body).toMatchObject({
      grossPaise: 3000000,
      reason: "Yearly increment",
    });
    expect(o.body.fromMonth).toMatch(/^\d{4}-\d{2}$/);
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("a refused salary line (month already used) shows the server message and keeps the dialog", async () => {
    api.mockImplementation(async (url, o) => {
      if (o?.method === "POST") throw Object.assign(new Error("A salary line from 2026-07 already exists."), { fields: {} }); // prettier-ignore
      return emp;
    });
    show();
    await userEvent.click(
      await screen.findByRole("button", { name: "Add salary change" }),
    );
    const dlg = within(screen.getByRole("dialog"));
    await userEvent.type(dlg.getByLabelText("New monthly gross (₹)"), "30000");
    await userEvent.type(dlg.getByLabelText("Reason"), "Increment");
    await userEvent.click(dlg.getByRole("button", { name: "Save" }));
    expect(
      await dlg.findByText("A salary line from 2026-07 already exists."),
    ).toBeInTheDocument();
  });

  it("marking as left sends the date and reason, then shows Left and a way back", async () => {
    show();
    await userEvent.click(
      await screen.findByRole("button", { name: "Mark as left" }),
    );
    const dlg = within(screen.getByRole("dialog"));
    await userEvent.selectOptions(dlg.getByLabelText("Reason"), "retired");
    await userEvent.click(dlg.getByRole("button", { name: "Mark as left" }));
    await vi.waitFor(() => expect(posts()).toHaveLength(1));
    expect(posts()[0][0]).toBe("/api/employees/e1/leave");
    expect(posts()[0][1].body.reason).toBe("retired");
    expect(posts()[0][1].body.leftAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(
      await screen.findByRole("button", { name: "Make active again" }),
    ).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "Make active again" }),
    );
    await vi.waitFor(() =>
      expect(posts().at(-1)[0]).toBe("/api/employees/e1/reactivate"),
    );
    expect(
      await screen.findByRole("button", { name: "Mark as left" }),
    ).toBeInTheDocument();
  });

  it("a left date before joining is stopped before the server is called", async () => {
    show();
    await userEvent.click(
      await screen.findByRole("button", { name: "Mark as left" }),
    );
    const dlg = within(screen.getByRole("dialog"));
    const date = dlg.getByLabelText("Last working date");
    await userEvent.clear(date);
    await userEvent.type(date, "2020-01-01");
    await userEvent.click(dlg.getByRole("button", { name: "Mark as left" }));
    expect(
      await dlg.findByText("Left date cannot be before the joining date"),
    ).toBeInTheDocument();
    expect(posts()).toHaveLength(0);
  });

  it("ticking a document saves the whole checklist", async () => {
    show();
    await userEvent.click(
      await screen.findByRole("checkbox", { name: "PAN copy" }),
    );
    await vi.waitFor(() => expect(posts()).toHaveLength(1));
    expect(posts()[0][1]).toMatchObject({
      method: "PATCH",
      body: { documents: ["photo", "pan_copy"] },
    });
  });

  it("shows an error with Retry when the employee cannot load", async () => {
    api.mockReset();
    api.mockRejectedValueOnce(new Error("Employee not found"));
    api.mockResolvedValue(emp);
    show();
    expect(await screen.findByText("Employee not found")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /try again/i }));
    expect(await screen.findByText("Sunita Verma")).toBeInTheDocument();
  });
});
