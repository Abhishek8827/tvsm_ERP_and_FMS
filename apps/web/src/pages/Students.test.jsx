import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "../components/ui";
import { Students } from "./Students";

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
const list = {
  page: 1,
  pageSize: 25,
  total: 2,
  counts: { active: 5, inactive: 2, total: 7 },
  sections: ["A", "B"],
  rows: [
    {
      id: "1",
      admissionNo: "2",
      name: "Asha",
      classKey: "1",
      section: "A",
      contactNo: "9876543210",
      address: "SIWAL",
      status: "active",
    },
    {
      id: "2",
      admissionNo: "10",
      name: "Bhumi",
      classKey: "1",
      section: "B",
      status: "active",
    },
  ],
};
function show() {
  return render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <ToastProvider>
        <MemoryRouter>
          <Students />
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
}
const urls = () => api.mock.calls.map((c) => String(c[0]));

describe("Students list", () => {
  beforeEach(() => {
    mockAccess = [];
    mockRole = "admin";
    api.mockReset();
    api.mockImplementation(async (url) => {
      if (String(url).includes("bulk-delete"))
        return { deleted: 1, requested: 1 };
      return list;
    });
  });

  it("each row has quick links: Fees for everyone, Collect for cashier/admin, Edit for the Admin only", async () => {
    for (const [role, collect, edit] of [
      ["admin", true, true],
      ["cashier", true, false],
      ["principal", false, false],
    ]) {
      mockRole = role;
      const { unmount } = show();
      await screen.findByText("Asha");
      const hrefOf = (name) =>
        screen
          .getAllByRole("link", { name })
          .map((a) => a.getAttribute("href"));
      expect(hrefOf("Fees")).toContain("/fees-database/students/1");
      if (collect)
        expect(hrefOf("Collect")).toContain("/collect-fee?student=1");
      else
        expect(screen.queryAllByRole("link", { name: "Collect" })).toHaveLength(
          0,
        );
      if (edit) expect(hrefOf("Edit")).toContain("/students/1/edit");
      else
        expect(screen.queryAllByRole("link", { name: "Edit" })).toHaveLength(0);
      unmount();
    }
  });

  it("shows no student counts, the address next to contact, and section options", async () => {
    show();
    expect(await screen.findByText("Asha")).toBeInTheDocument();
    expect(screen.queryByText("Active students")).toBeNull();
    expect(screen.queryByText("Grand total")).toBeNull();
    expect(screen.getByText("SIWAL")).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "B" })).toBeInTheDocument();
  });

  it("starts sorted by scholar number; clicking Student sorts by name, again reverses", async () => {
    show();
    await screen.findByText("Asha");
    expect(urls()[0]).toContain("sort=admissionNo");
    expect(urls()[0]).toContain("dir=asc");
    await userEvent.click(
      screen.getByRole("button", { name: "Sort by Student" }),
    );
    await screen.findByText("Asha");
    expect(urls().at(-1)).toContain("sort=name");
    expect(urls().at(-1)).toContain("dir=asc");
    await userEvent.click(
      screen.getByRole("button", { name: "Sort by Student" }),
    );
    await screen.findByText("Asha");
    expect(urls().at(-1)).toContain("dir=desc");
    await userEvent.click(
      screen.getByRole("button", { name: "Sort by Adm. no" }),
    );
    await screen.findByText("Asha");
    expect(urls().at(-1)).toContain("sort=admissionNo");
  });

  it("section filter is sent to the server", async () => {
    show();
    await screen.findByText("Asha");
    await userEvent.selectOptions(screen.getByLabelText("Section"), "B");
    await screen.findByText("Asha");
    expect(urls().at(-1)).toContain("section=B");
  });

  it("bulk delete needs ticks, the word DELETE and a reason, then calls the server", async () => {
    show();
    await screen.findByText("Asha");
    expect(
      screen.queryByRole("button", { name: /Delete selected/ }),
    ).toBeNull();
    await userEvent.click(screen.getByLabelText("Select Asha"));
    await userEvent.click(
      screen.getByRole("button", { name: "Delete selected (1)" }),
    );
    const dialog = screen.getByRole("dialog");
    const confirm = within(dialog).getByRole("button", {
      name: "Delete students",
    });
    expect(confirm).toBeDisabled();
    await userEvent.type(
      within(dialog).getByLabelText("Reason (required)"),
      "duplicate entry",
    );
    await userEvent.type(
      within(dialog).getByLabelText("Type DELETE to confirm"),
      "DELETE",
    );
    await userEvent.click(confirm);
    await screen.findByText("1 students permanently deleted.");
    const call = api.mock.calls.find((c) =>
      String(c[0]).includes("bulk-delete"),
    );
    expect(call[1].body).toEqual({ ids: ["1"], reason: "duplicate entry" });
  });

  it("Cashier sees no tick boxes, no delete and no edit", async () => {
    mockRole = "cashier";
    show();
    await screen.findByText("Asha");
    expect(screen.queryByLabelText("Select Asha")).toBeNull();
    expect(screen.queryByText("Add student")).toBeNull();
    expect(screen.queryByText("Edit")).toBeNull();
  });
  it("Cashier gets Add student and Edit when the Admin switched it on, but still no delete", async () => {
    mockRole = "cashier";
    mockAccess = ["cashier.student.write"];
    show();
    await screen.findByText("Asha");
    expect(screen.getByText("Add student")).toBeInTheDocument();
    expect(screen.getAllByText("Edit").length).toBeGreaterThan(0);
    expect(screen.queryByLabelText("Select Asha")).toBeNull();
  });
});
