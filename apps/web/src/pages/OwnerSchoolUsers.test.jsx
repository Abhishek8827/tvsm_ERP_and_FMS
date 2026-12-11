import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "../components/ui";
import { OwnerSchoolUsers } from "./OwnerSchoolUsers";

vi.mock("../api/client", () => ({ api: vi.fn() }));
import { api } from "../api/client";

const user = (over = {}) => ({
  id: "u1",
  name: "Ravi Cashier",
  email: "ravi@x.com",
  role: "cashier",
  isActive: true,
  lastLoginAt: null,
  lastActivityAt: null,
  ...over,
});
const calls = [];
beforeEach(() => {
  api.mockReset();
  calls.length = 0;
  api.mockImplementation(async (url, opts) => {
    calls.push([url, opts]);
    if (url === "/api/owner/schools/tvsm/users" && !opts)
      return {
        school: { tenantId: "tvsm", schoolId: "572078", name: "TVSM School" },
        rows: [user()],
      };
    if (url.startsWith("/api/owner/audit"))
      return {
        rows: [
          {
            at: "2026-11-01T05:00:00Z",
            action: "create_user",
            detail: { email: "ravi@x.com" },
          },
        ],
      };
    if (url.endsWith("/activity"))
      return {
        user: user(),
        rows: [{ at: "2026-11-01T05:00:00Z", action: "update", entity: "fee" }],
      };
    return {};
  });
});
const show = () =>
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <MemoryRouter initialEntries={["/owner/schools/tvsm"]}>
        <ToastProvider>
          <Routes>
            <Route
              path="/owner/schools/:tenantId"
              element={<OwnerSchoolUsers />}
            />
          </Routes>
        </ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
const writes = () => calls.filter(([, o]) => o?.method);

describe("Owner: one school's users", () => {
  it("lists the users and the Owner's own activity in this school", async () => {
    show();
    expect(await screen.findByText("Ravi Cashier")).toBeInTheDocument();
    expect(screen.getByText("TVSM School: users")).toBeInTheDocument();
    expect(
      await screen.findByText(/User added: ravi@x.com/),
    ).toBeInTheDocument();
    expect(calls.some(([u]) => u === "/api/owner/audit?tenantId=tvsm")).toBe(
      true,
    );
  });
  it("shows an error with Try again when users cannot load", async () => {
    api.mockImplementation(async (url) => {
      if (url.startsWith("/api/owner/audit")) return { rows: [] };
      throw new Error("Server down");
    });
    show();
    expect(await screen.findByText(/Server down/)).toBeInTheDocument();
  });
  it("shows what a person did (action and entity only)", async () => {
    show();
    await userEvent.click(
      await screen.findByRole("button", { name: "Activity" }),
    );
    expect(await screen.findByText("update · fee")).toBeInTheDocument();
  });
  it("adds a user", async () => {
    show();
    await userEvent.click(
      await screen.findByRole("button", { name: "Add user" }),
    );
    const dlg = within(screen.getByRole("dialog"));
    await userEvent.type(dlg.getByLabelText("Name"), "New Principal");
    await userEvent.type(
      dlg.getByLabelText("Email (used to sign in)"),
      "p@x.com",
    );
    await userEvent.type(dlg.getByLabelText("First password"), "Str0ng-pass-1");
    await userEvent.click(dlg.getByRole("button", { name: "Add user" }));
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toEqual([
      "/api/owner/schools/tvsm/users",
      {
        method: "POST",
        body: {
          name: "New Principal",
          email: "p@x.com",
          role: "cashier",
          password: "Str0ng-pass-1",
        },
      },
    ]);
  });
  it("edit sends only what changed", async () => {
    show();
    await userEvent.click(await screen.findByRole("button", { name: "Edit" }));
    const dlg = within(screen.getByRole("dialog"));
    const email = dlg.getByLabelText("Email");
    await userEvent.clear(email);
    await userEvent.type(email, "new@x.com");
    await userEvent.click(dlg.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toEqual([
      "/api/owner/schools/tvsm/users/u1",
      { method: "PATCH", body: { email: "new@x.com" } },
    ]);
  });
  it("gives a person a separate login with a new email and password", async () => {
    show();
    await userEvent.click(
      await screen.findByRole("button", { name: "Separate login" }),
    );
    const dlg = within(screen.getByRole("dialog"));
    await userEvent.type(
      dlg.getByLabelText("New email for the school login"),
      "own@x.com",
    );
    await userEvent.type(dlg.getByLabelText("New password"), "N3w-strong-pass");
    await userEvent.click(
      dlg.getByRole("button", { name: "Create separate login" }),
    );
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toEqual([
      "/api/owner/schools/tvsm/users/u1/separate-login",
      {
        method: "POST",
        body: { email: "own@x.com", password: "N3w-strong-pass" },
      },
    ]);
  });
  it("resets the password, switches off, and deletes", async () => {
    show();
    await userEvent.click(
      await screen.findByRole("button", { name: "Reset password" }),
    );
    let dlg = within(screen.getByRole("dialog"));
    await userEvent.type(dlg.getByLabelText("New password"), "N3w-strong-pass");
    await userEvent.click(dlg.getByRole("button", { name: "Reset password" }));
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toEqual([
      "/api/owner/schools/tvsm/users/u1/reset-password",
      { method: "POST", body: { password: "N3w-strong-pass" } },
    ]);

    await userEvent.click(
      await screen.findByRole("button", { name: "Switch off" }),
    );
    await waitFor(() => expect(writes()).toHaveLength(2));
    expect(writes()[1][1]).toEqual({
      method: "PATCH",
      body: { isActive: false },
    });

    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    dlg = within(screen.getByRole("dialog"));
    await userEvent.click(dlg.getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(writes()).toHaveLength(3));
    expect(writes()[2]).toEqual([
      "/api/owner/schools/tvsm/users/u1",
      { method: "DELETE" },
    ]);
  });
});
