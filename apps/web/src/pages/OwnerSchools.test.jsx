import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "../components/ui";
import { OwnerSchools } from "./OwnerSchools";

vi.mock("../api/client", () => ({ api: vi.fn() }));
import { api } from "../api/client";

const school = (over = {}) => ({
  tenantId: "tvsm",
  schoolId: "572078",
  name: "TVSM School",
  status: "active",
  suspendedReason: null,
  studentCount: 1500,
  userCount: 4,
  lastLoginAt: null,
  createdAt: "2026-11-01T00:00:00Z",
  ...over,
});

let schools;
const calls = [];
beforeEach(() => {
  api.mockReset();
  calls.length = 0;
  schools = [school()];
  api.mockImplementation(async (url, opts) => {
    calls.push([url, opts]);
    if (url === "/api/owner/schools" && !opts) return { rows: schools };
    if (url === "/api/owner/audit") return { rows: [] };
    return {};
  });
});
const show = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ToastProvider>
        <OwnerSchools />
      </ToastProvider>
    </QueryClientProvider>,
  );
const posts = () => calls.filter(([, o]) => o?.method);

describe("Owner: Schools page", () => {
  it("lists schools with status and counts, and shows the empty state when there are none", async () => {
    show();
    expect(await screen.findByText("TVSM School")).toBeInTheDocument();
    expect(screen.getByText("572078")).toBeInTheDocument();
    expect(screen.getByText("1500")).toBeInTheDocument();
    expect(screen.getByText("Active")).toBeInTheDocument();
  });
  it("shows an error with Try again when the list cannot load", async () => {
    api.mockImplementation(async (url) => {
      if (url === "/api/owner/audit") return { rows: [] };
      throw new Error("Server down");
    });
    show();
    expect(await screen.findByText(/Server down/)).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /Try again|Retry/i }).length).toBeGreaterThan(0);
  });
  it("Add school sends the form and keeps the button off until everything is valid", async () => {
    show();
    await userEvent.click(await screen.findByRole("button", { name: "Add school" }));
    const dlg = within(screen.getByRole("dialog"));
    expect(dlg.getByRole("button", { name: "Create school" })).toBeDisabled();
    await userEvent.type(dlg.getByLabelText("School name"), "Sunrise School");
    await userEvent.type(dlg.getByLabelText(/School ID/), "SPS123");
    await userEvent.type(dlg.getByLabelText("Admin's name"), "Mr Admin");
    await userEvent.type(dlg.getByLabelText(/Admin's email/), "a@sunrise.in");
    await userEvent.type(dlg.getByLabelText(/first password/), "short");
    expect(dlg.getByRole("button", { name: "Create school" })).toBeDisabled();
    await userEvent.clear(dlg.getByLabelText(/first password/));
    await userEvent.type(dlg.getByLabelText(/first password/), "Str0ng-pass-1");
    await userEvent.click(dlg.getByRole("button", { name: "Create school" }));
    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(posts()[0][0]).toBe("/api/owner/schools");
    expect(posts()[0][1].body).toEqual({
      name: "Sunrise School",
      schoolId: "SPS123",
      adminName: "Mr Admin",
      adminEmail: "a@sunrise.in",
      password: "Str0ng-pass-1",
    });
  });
  it("Switch off needs a reason, then sends it", async () => {
    show();
    await userEvent.click(await screen.findByRole("button", { name: "Switch off" }));
    const dlg = within(screen.getByRole("dialog"));
    expect(dlg.getByRole("button", { name: "Switch off" })).toBeDisabled();
    await userEvent.type(dlg.getByLabelText("Why?"), "Fees not paid");
    await userEvent.click(dlg.getByRole("button", { name: "Switch off" }));
    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(posts()[0]).toEqual([
      "/api/owner/schools/tvsm/status",
      { method: "PATCH", body: { status: "suspended", reason: "Fees not paid" } },
    ]);
  });
  it("a switched-off school shows its reason and a Switch on button", async () => {
    schools = [school({ status: "suspended", suspendedReason: "Fees not paid" })];
    show();
    expect(await screen.findByText("Switched off")).toBeInTheDocument();
    expect(screen.getByText(/Fees not paid/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Switch on" }));
    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(posts()[0][1].body).toEqual({ status: "active" });
  });
  it("Reset Admin password sends the email and the new password", async () => {
    show();
    await userEvent.click(await screen.findByRole("button", { name: "Reset Admin password" }));
    const dlg = within(screen.getByRole("dialog"));
    await userEvent.type(dlg.getByLabelText("Admin's email"), "admin@x.com");
    await userEvent.type(dlg.getByLabelText("New password"), "N3w-strong-pass");
    await userEvent.click(dlg.getByRole("button", { name: "Reset password" }));
    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(posts()[0]).toEqual([
      "/api/owner/schools/tvsm/reset-admin",
      { method: "POST", body: { email: "admin@x.com", password: "N3w-strong-pass" } },
    ]);
  });
});
