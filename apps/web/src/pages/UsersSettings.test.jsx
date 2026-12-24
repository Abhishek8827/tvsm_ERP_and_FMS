import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ToastProvider } from "../components/ui";
import { UsersSettings } from "./UsersSettings";

vi.mock("../api/client", () => ({ api: vi.fn() }));
vi.mock("../auth/AuthContext", () => ({
  useAuth: () => ({ user: { id: "u1" } }),
}));
import { api } from "../api/client";

const rows = [
  {
    id: "u1",
    name: "Abhishek Wani",
    email: "a@x.com",
    role: "admin",
    isActive: true,
  },
  {
    id: "u2",
    name: "Ravi Cashier",
    email: "r@x.com",
    role: "cashier",
    isActive: true,
  },
];
function show() {
  api.mockReset();
  api.mockImplementation(async (url, opts) => {
    if (opts?.method) return { ok: true };
    return { rows, total: 2 };
  });
  return render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <ToastProvider>
        <UsersSettings />
      </ToastProvider>
    </QueryClientProvider>,
  );
}

describe("Users & Settings: edit and delete", () => {
  it("own row has no Delete button; Edit details saves only what changed", async () => {
    const user = userEvent.setup();
    show();
    await screen.findByText("Ravi Cashier");
    expect(screen.getAllByRole("button", { name: "Delete" })).toHaveLength(1);
    await user.click(
      screen.getAllByRole("button", { name: "Edit details" })[1],
    );
    const name = screen.getByLabelText("Full name");
    await user.clear(name);
    await user.type(name, "Ravi Kumar");
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(api).toHaveBeenCalledWith("/api/users/u2", {
        method: "PATCH",
        body: { name: "Ravi Kumar" },
      }),
    );
  });

  it("Delete asks first, then calls DELETE", async () => {
    const user = userEvent.setup();
    show();
    await screen.findByText("Ravi Cashier");
    await user.click(screen.getByRole("button", { name: "Delete" }));
    expect(api).not.toHaveBeenCalledWith("/api/users/u2", { method: "DELETE" });
    await user.click(screen.getByRole("button", { name: "Delete user" }));
    await waitFor(() =>
      expect(api).toHaveBeenCalledWith("/api/users/u2", { method: "DELETE" }),
    );
  });

  it("a person with entries cannot be deleted: the Admin is offered Switch off instead", async () => {
    const user = userEvent.setup();
    show();
    api.mockImplementation(async (url, opts) => {
      if (opts?.method === "DELETE")
        throw Object.assign(new Error("has entries"), {
          code: "HAS_HISTORY",
          status: 409,
        });
      if (opts?.method) return { ok: true };
      return { rows, total: 2 };
    });
    await screen.findByText("Ravi Cashier");
    await user.click(screen.getByRole("button", { name: "Delete" }));
    await user.click(screen.getByRole("button", { name: "Delete user" }));
    await user.click(
      await screen.findByRole("button", { name: "Switch off instead" }),
    );
    await waitFor(() =>
      expect(api).toHaveBeenCalledWith("/api/users/u2", {
        method: "PATCH",
        body: { isActive: false },
      }),
    );
  });
});

describe("Users & Settings: Teacher login", () => {
  it("a Teacher needs a staff record; the choice is sent with the new login", async () => {
    const user = userEvent.setup();
    show();
    api.mockImplementation(async (url, opts) => {
      if (opts?.method) return { ok: true };
      if (url.startsWith("/api/employees"))
        return { rows: [{ id: "e1", name: "Mrs Rao", empCode: "T-07" }], total: 1 }; // prettier-ignore
      return { rows, total: 2 };
    });
    await screen.findByText("Ravi Cashier");
    await user.click(screen.getByRole("button", { name: "Add user" }));
    await user.type(screen.getByLabelText("Full name"), "Mrs Rao");
    await user.type(screen.getByLabelText(/Email/), "rao@x.com");
    await user.type(screen.getByLabelText("Password"), "Password-123");
    await user.selectOptions(screen.getByLabelText("Role"), "teacher");
    const create = screen.getByRole("button", { name: "Create user" });
    expect(create).toBeDisabled(); // no staff record chosen yet
    await user.selectOptions(await screen.findByLabelText("Staff record of this teacher"), "e1"); // prettier-ignore
    expect(create).toBeEnabled();
    await user.click(create);
    await waitFor(() =>
      expect(api).toHaveBeenCalledWith("/api/users", {
        method: "POST",
        body: { name: "Mrs Rao", email: "rao@x.com", role: "teacher", employeeId: "e1", password: "Password-123" }, // prettier-ignore
      }),
    );
  });
  it("other roles never send a staff record", async () => {
    const user = userEvent.setup();
    show();
    await screen.findByText("Ravi Cashier");
    await user.click(screen.getByRole("button", { name: "Add user" }));
    await user.type(screen.getByLabelText("Full name"), "New Cashier");
    await user.type(screen.getByLabelText(/Email/), "c@x.com");
    await user.type(screen.getByLabelText("Password"), "Password-123");
    await user.click(screen.getByRole("button", { name: "Create user" }));
    await waitFor(() => {
      const call = api.mock.calls.find((c) => c[0] === "/api/users" && c[1]?.method === "POST"); // prettier-ignore
      expect(call[1].body).not.toHaveProperty("employeeId");
    });
  });
});
