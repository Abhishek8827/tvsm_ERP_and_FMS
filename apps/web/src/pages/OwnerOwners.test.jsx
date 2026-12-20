import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "../components/ui";
import { OwnerOwners } from "./OwnerOwners";

vi.mock("../api/client", () => ({ api: vi.fn() }));
import { api } from "../api/client";

const me = {
  id: "o1",
  name: "Abhishek",
  email: "me@x.com",
  isActive: true,
  lastLoginAt: "2026-12-20T05:00:00Z",
  isYou: true,
};
const other = {
  id: "o2",
  name: "Old Owner",
  email: "old@x.com",
  isActive: true,
  lastLoginAt: null,
  isYou: false,
};
const calls = [];
let owners;
beforeEach(() => {
  api.mockReset();
  calls.length = 0;
  owners = [me, other];
  api.mockImplementation(async (url, opts) => {
    calls.push([url, opts]);
    if (url === "/api/owner/owners" && !opts) return { rows: owners };
    if (url.startsWith("/api/owner/audit"))
      return {
        rows: [
          {
            at: "2026-12-20T05:00:00Z",
            action: "create_owner",
            actorName: "Abhishek",
            detail: { email: "me@x.com" },
          },
        ],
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
      <MemoryRouter>
        <ToastProvider>
          <OwnerOwners />
        </ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
const writes = () => calls.filter(([, o]) => o?.method);
const rowOf = (name) => within(screen.getByText(name).closest("tr"));

describe("Owner: Owners page", () => {
  it("lists the Owners with last sign-in and the recent Owner actions", async () => {
    show();
    expect(await screen.findByText("Old Owner")).toBeInTheDocument();
    expect(screen.getByText("(you)")).toBeInTheDocument();
    expect(screen.getByText("Never")).toBeInTheDocument();
    expect(
      await screen.findByText(/Owner added: me@x.com/),
    ).toBeInTheDocument();
    expect(calls.some(([u]) => u === "/api/owner/audit?kind=owners")).toBe(
      true,
    );
  });
  it("your own row has no Switch off or Delete", async () => {
    show();
    await screen.findByText("Old Owner");
    const mine = rowOf("Abhishek");
    expect(mine.queryByRole("button", { name: "Switch off" })).toBeNull();
    expect(mine.queryByRole("button", { name: "Delete" })).toBeNull();
    expect(mine.getByRole("button", { name: "Reset password" })).toBeTruthy();
  });
  it("shows an empty state when there are no Owners", async () => {
    owners = [];
    show();
    expect(await screen.findByText("No Owners")).toBeInTheDocument();
  });
  it("shows the error when the list cannot load", async () => {
    api.mockImplementation(async () => {
      throw Object.assign(new Error("Server down"), { code: "X" });
    });
    show();
    expect(
      await screen.findAllByText(/Server down|went wrong|could not/i),
    ).not.toHaveLength(0);
  });
  it("adds an Owner only with a 12-character password", async () => {
    show();
    await userEvent.click(
      await screen.findByRole("button", { name: "Add Owner" }),
    );
    const dlg = within(screen.getByRole("dialog"));
    await userEvent.type(dlg.getByLabelText("Name"), "New Owner");
    await userEvent.type(dlg.getByLabelText(/^Email/), "new@x.com");
    await userEvent.type(dlg.getByLabelText("First password"), "Short-pass");
    expect(dlg.getByRole("button", { name: "Add Owner" })).toBeDisabled();
    await userEvent.type(dlg.getByLabelText("First password"), "-and-longer");
    await userEvent.click(dlg.getByRole("button", { name: "Add Owner" }));
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toEqual([
      "/api/owner/owners",
      {
        method: "POST",
        body: {
          name: "New Owner",
          email: "new@x.com",
          password: "Short-pass-and-longer",
        },
      },
    ]);
  });
  it("edit sends only the name; there is no email field", async () => {
    show();
    await screen.findByText("Old Owner");
    await userEvent.click(
      rowOf("Old Owner").getByRole("button", { name: "Edit" }),
    );
    const dlg = within(screen.getByRole("dialog"));
    expect(dlg.queryByLabelText(/email/i)).toBeNull();
    const name = dlg.getByLabelText("Name");
    await userEvent.clear(name);
    await userEvent.type(name, "Renamed Owner");
    await userEvent.click(dlg.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toEqual([
      "/api/owner/owners/o2",
      { method: "PATCH", body: { name: "Renamed Owner" } },
    ]);
  });
  it("resets a password, switches off, and deletes another Owner", async () => {
    show();
    await screen.findByText("Old Owner");
    await userEvent.click(
      rowOf("Old Owner").getByRole("button", { name: "Reset password" }),
    );
    let dlg = within(screen.getByRole("dialog"));
    await userEvent.type(
      dlg.getByLabelText("New password"),
      "N3w-owner-password",
    );
    await userEvent.click(dlg.getByRole("button", { name: "Reset password" }));
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toEqual([
      "/api/owner/owners/o2/reset-password",
      { method: "POST", body: { password: "N3w-owner-password" } },
    ]);
    await userEvent.click(
      rowOf("Old Owner").getByRole("button", { name: "Switch off" }),
    );
    await waitFor(() => expect(writes()).toHaveLength(2));
    expect(writes()[1]).toEqual([
      "/api/owner/owners/o2",
      { method: "PATCH", body: { isActive: false } },
    ]);
    await userEvent.click(
      rowOf("Old Owner").getByRole("button", { name: "Delete" }),
    );
    dlg = within(screen.getByRole("dialog"));
    await userEvent.click(dlg.getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(writes()).toHaveLength(3));
    expect(writes()[2]).toEqual(["/api/owner/owners/o2", { method: "DELETE" }]);
  });
});
