import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "../components/ui";
import { Session } from "./Session";

vi.mock("../api/client", () => ({ api: vi.fn() }));
vi.mock("../auth/AuthContext", () => ({ useAuth: () => ({ role: mockRole }) }));
import { api } from "../api/client";

let mockRole = "admin";
let preview;
const sessions = {
  sessions: [
    { fy: '2025-26', status: 'closed', closedAt: '2026-04-02T05:00:00Z', closedByName: 'Admin',
      summary: { students: 12, schoolCarryPaise: 500000, transportCarryPaise: 100000,
        lateFeeDroppedPaise: 2000, carryCharges: 14, balances: { cashPaise: 90000, pettyPaise: 1000, banks: [{ bankId: 'b1', name: 'SBI', paise: 700000 }], transportPaise: 0 } },
      closing: null },
    { fy: '2026-27', status: 'open', closedAt: null, summary: null, closing: null },
  ],
}; // prettier-ignore
const okChecks = [
  { key: "oldest", label: "Oldest year first", ok: true, detail: "" },
];
function show() {
  return render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <ToastProvider>
        <MemoryRouter>
          <Session />
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

describe("Session screen", () => {
  beforeEach(() => {
    api.mockReset();
    mockRole = "admin";
    preview = {
      fy: '2026-27', toFy: '2027-28', ready: true, checks: okChecks,
      carry: { students: 3, schoolCarryPaise: 300000, transportCarryPaise: 50000, lateFeeDroppedPaise: 1000 },
    }; // prettier-ignore
    api.mockImplementation(async (url) => {
      if (url === "/api/session") return sessions;
      if (url.startsWith("/api/session/preview")) return preview;
      return { ok: true };
    });
  });

  it("opens on the open year with the carry preview and an enabled Close button for Admin", async () => {
    show();
    expect(
      await screen.findByText("School Old Fees to carry"),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Close 2026-27" })).toBeEnabled();
  });

  it("Close stays disabled and shows the reason while a check fails", async () => {
    preview.ready = false;
    preview.checks = [
      {
        key: "backup",
        label: "A backup was taken in the last 24 hours",
        ok: false,
        detail: "The last backup is older than 24 hours. Take a fresh one.",
      },
    ];
    show();
    expect(
      await screen.findByText(
        "The last backup is older than 24 hours. Take a fresh one.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Close 2026-27" }),
    ).toBeDisabled();
  });

  it("Principal sees the preview but no Close button", async () => {
    mockRole = "principal";
    show();
    expect(
      await screen.findByText("School Old Fees to carry"),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Close 2026-27/ }),
    ).not.toBeInTheDocument();
  });

  it("confirm needs the typed year and a 4-digit PIN, sends both, and shows success", async () => {
    const user = userEvent.setup();
    show();
    await user.click(
      await screen.findByRole("button", { name: "Close 2026-27" }),
    );
    const go = screen.getByRole("button", { name: "Close this year" });
    expect(go).toBeDisabled();
    await user.type(screen.getByLabelText(/Type 2026-27/), "2026-27");
    await user.type(screen.getByLabelText(/Settings PIN/), "12ab3456");
    expect(screen.getByLabelText(/Settings PIN/)).toHaveValue("1234");
    await user.click(go);
    await waitFor(() =>
      expect(api).toHaveBeenCalledWith("/api/session/close", {
        method: "POST",
        body: { fy: "2026-27", confirmText: "2026-27", pin: "1234" },
      }),
    );
    expect(
      await screen.findByText(/is closed\. Old Fees carried/),
    ).toBeInTheDocument();
  });

  it("a wrong PIN from the server is shown inside the dialog", async () => {
    const user = userEvent.setup();
    api.mockImplementation(async (url) => {
      if (url === "/api/session") return sessions;
      if (url.startsWith("/api/session/preview")) return preview;
      throw Object.assign(new Error("Wrong PIN. 4 tries left."), {
        code: "PIN_WRONG",
      });
    });
    show();
    await user.click(
      await screen.findByRole("button", { name: "Close 2026-27" }),
    );
    await user.type(screen.getByLabelText(/Type 2026-27/), "2026-27");
    await user.type(screen.getByLabelText(/Settings PIN/), "0000");
    await user.click(screen.getByRole("button", { name: "Close this year" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Wrong PIN");
  });

  it("clicking a closed year shows its summary (carried amounts, 31 March balances)", async () => {
    const user = userEvent.setup();
    show();
    await user.click(await screen.findByRole("button", { name: /2025-26/ }));
    expect(await screen.findByText("Balances on 31 March")).toBeInTheDocument();
    expect(screen.getByText("SBI")).toBeInTheDocument();
    expect(screen.getByText(/read-only/)).toBeInTheDocument();
  });

  it("a failed close shows the frozen warning and offers to run it again", async () => {
    api.mockImplementation(async (url) => {
      if (url === "/api/session")
        return {
          sessions: [
            {
              ...sessions.sessions[1],
              closing: { stage: "failed", error: "Network" },
            },
          ],
        };
      return preview;
    });
    show();
    expect(
      await screen.findByText(/did not finish: Network/),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Run the close again" }),
    ).toBeEnabled();
  });

  it("shows an error with Retry when the list cannot load", async () => {
    api.mockRejectedValue(new Error("Server down"));
    show();
    expect(await screen.findByText("Server down")).toBeInTheDocument();
  });
});
