import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "../components/ui";
import { Employees } from "./Employees";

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
const row = (o) => ({
  id: "1", empCode: "101", name: "Sunita Verma", fatherName: "R Verma", designation: "PRT",
  group: "teaching", joiningDate: "2024-07-01T00:00:00.000Z", phone: "9876543210", status: "active", ...o,
}); // prettier-ignore
const list = (rows, o = {}) => ({
  page: 1, pageSize: 25, total: rows.length, counts: { active: rows.length, left: 0 }, rows, ...o,
}); // prettier-ignore
function show() {
  return render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <ToastProvider>
        <MemoryRouter>
          <Employees />
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
}
const urls = () => api.mock.calls.map((c) => String(c[0]));

describe("Employees list", () => {
  beforeEach(() => {
    mockAccess = [];
    mockRole = "admin";
    api.mockReset();
  });

  it("shows the employees, the counts, and asks for active staff first", async () => {
    api.mockResolvedValue(
      list([
        row({}),
        row({ id: "2", empCode: "102", name: "Ramesh Jain", group: "admin" }),
      ]),
    );
    show();
    expect(await screen.findByText("Sunita Verma")).toBeInTheDocument();
    expect(screen.getByText("Ramesh Jain")).toBeInTheDocument();
    expect(screen.getByText("2 active · 0 left")).toBeInTheDocument();
    expect(urls()[0]).toContain("status=active");
  });

  it("the Admin can add and edit; the Principal only looks", async () => {
    api.mockResolvedValue(list([row({})]));
    const { unmount } = show();
    await screen.findByText("Sunita Verma");
    expect(screen.getByRole("link", { name: "Add employee" })).toHaveAttribute(
      "href",
      "/employees/new",
    );
    expect(screen.getByRole("link", { name: "Edit" })).toHaveAttribute(
      "href",
      "/employees/1/edit",
    );
    unmount();
    mockRole = "principal";
    show();
    await screen.findByText("Sunita Verma");
    expect(screen.queryByRole("link", { name: "Add employee" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Edit" })).toBeNull();
  });

  it("a left employee shows the reason and date", async () => {
    api.mockResolvedValue(
      list([
        row({
          status: "left",
          leftReason: "retired",
          leftAt: "2026-03-31T00:00:00.000Z",
        }),
      ]),
    );
    show();
    expect(await screen.findByText(/Left · Retired/)).toBeInTheDocument();
  });

  it("an empty school says how to start (Admin) or waits (Principal)", async () => {
    api.mockResolvedValue(list([]));
    const { unmount } = show();
    expect(await screen.findByText("No employees found")).toBeInTheDocument();
    expect(
      screen.getByText("Add the first employee to get started."),
    ).toBeInTheDocument();
    unmount();
    mockRole = "principal";
    show();
    expect(
      await screen.findByText(
        "Employees will appear here once the Admin adds them.",
      ),
    ).toBeInTheDocument();
  });

  it("shows the server error with a Retry", async () => {
    api.mockRejectedValueOnce(new Error("Server is down"));
    api.mockResolvedValue(list([row({})]));
    show();
    expect(await screen.findByText("Server is down")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /try again/i }));
    expect(await screen.findByText("Sunita Verma")).toBeInTheDocument();
  });

  it("typing a search calls the server once after typing stops, not on every key", async () => {
    api.mockResolvedValue(list([row({})]));
    show();
    await screen.findByText("Sunita Verma");
    const before = urls().length;
    await userEvent.type(screen.getByLabelText("Search"), "sunita");
    expect(await screen.findByText("Sunita Verma")).toBeInTheDocument();
    await vi.waitFor(() =>
      expect(urls().some((u) => u.includes("q=sunita"))).toBe(true),
    );
    const withQ = urls()
      .slice(before)
      .filter((u) => u.includes("q="));
    expect(withQ).toHaveLength(1);
  });

  it("changing the group asks the server for that group", async () => {
    api.mockResolvedValue(list([row({})]));
    show();
    await screen.findByText("Sunita Verma");
    await userEvent.selectOptions(screen.getByLabelText("Group"), "admin");
    await vi.waitFor(() =>
      expect(urls().some((u) => u.includes("group=admin"))).toBe(true),
    );
  });
});
