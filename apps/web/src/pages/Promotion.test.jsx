import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "../components/ui";
import { Promotion } from "./Promotion";

vi.mock("../api/client", () => ({ api: vi.fn() }));
vi.mock("../auth/AuthContext", () => ({ useAuth: () => ({ role: mockRole }) }));
import { api } from "../api/client";

let mockRole = "admin";
let list;
let preview;
const sessions = { sessions: [
  { fy: '2026-27', status: 'open', closing: null },
  { fy: '2025-26', status: 'closed', closing: null },
] }; // prettier-ignore
const row = (id, name, classKey, extra = {}) => ({
  id, admissionNo: id, name, classKey, section: 'A', stream: null, outcome: null, toStream: null, problem: null, ...extra,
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
          <Promotion />
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

describe("Promotion screen", () => {
  beforeEach(() => {
    api.mockReset();
    mockRole = "admin";
    list = {
      fy: '2025-26', toFy: '2026-27', fromClosed: true, applied: false, run: null,
      counts: { promote: 0, keep: 0, passed_out: 0, left_without_tc: 0, unmarked: 4, invalid: 0 },
      total: 4, page: 1, limit: 200,
      rows: [row('1', 'Asha', '5'), row('2', 'Ben', '5', { outcome: 'keep' }), row('3', 'Chitra', '10'), row('4', 'Dev', '12')],
    }; // prettier-ignore
    preview = {
      fy: "2025-26",
      toFy: "2026-27",
      ready: true,
      checks: [
        {
          key: "closed",
          label: "Session 2025-26 is closed",
          ok: true,
          detail: "",
        },
      ],
    };
    api.mockImplementation(async (url) => {
      if (url === "/api/session") return sessions;
      if (url.startsWith("/api/promotion/preview")) return preview;
      if (url.startsWith("/api/promotion?")) return list;
      return { ok: true, moved: 4, toFy: "2026-27" };
    });
  });

  it("defaults to the newest closed year and lists students with outcome dropdowns", async () => {
    show();
    expect(
      await screen.findByLabelText("Outcome for Asha"),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Outcome for Ben")).toHaveValue("keep");
    expect(api).toHaveBeenCalledWith(expect.stringContaining("fy=2025-26"));
  });

  it("class 12 has no Promote and class 5 has no Passed out", async () => {
    show();
    const dev = await screen.findByLabelText("Outcome for Dev");
    expect(
      within(dev).queryByRole("option", { name: "Promote" }),
    ).not.toBeInTheDocument();
    expect(
      within(dev).getByRole("option", { name: "Passed out" }),
    ).toBeInTheDocument();
    const asha = screen.getByLabelText("Outcome for Asha");
    expect(
      within(asha).queryByRole("option", { name: "Passed out" }),
    ).not.toBeInTheDocument();
  });

  it("class 10 promote asks for a stream and blocks saving until chosen", async () => {
    const user = userEvent.setup();
    show();
    await user.selectOptions(
      await screen.findByLabelText("Outcome for Chitra"),
      "promote",
    );
    expect(screen.getByRole("button", { name: /Save draft/ })).toBeDisabled();
    await user.selectOptions(
      screen.getByLabelText("Stream for Chitra"),
      "SCIENCE",
    );
    expect(screen.getByRole("button", { name: /Save draft/ })).toBeEnabled();
  });

  it("bulk sets only unmarked students and never overwrites a marked one", async () => {
    const user = userEvent.setup();
    show();
    await user.selectOptions(
      await screen.findByLabelText(/Mark all unmarked/),
      "keep",
    );
    await user.click(screen.getByRole("button", { name: /Set 3 student/ }));
    expect(screen.getByLabelText("Outcome for Asha")).toHaveValue("keep");
    expect(screen.getByLabelText("Outcome for Chitra")).toHaveValue("keep");
    expect(screen.getByLabelText("Outcome for Dev")).toHaveValue("keep");
    // Ben was already marked keep; try bulk with another outcome: he stays keep
    await user.selectOptions(
      screen.getByLabelText(/Mark all unmarked/),
      "left_without_tc",
    );
    expect(
      screen.getByRole("button", { name: /Set 0 student|^Set\s*student/ }),
    ).toBeDisabled();
    expect(screen.getByLabelText("Outcome for Ben")).toHaveValue("keep");
  });

  it("Save draft sends only the changed rows", async () => {
    const user = userEvent.setup();
    show();
    await user.selectOptions(
      await screen.findByLabelText("Outcome for Asha"),
      "promote",
    );
    await user.click(screen.getByRole("button", { name: /Save draft/ }));
    await waitFor(() =>
      expect(api).toHaveBeenCalledWith("/api/promotion/decisions", {
        method: "PUT",
        body: {
          fy: "2025-26",
          decisions: [{ studentId: "1", outcome: "promote" }],
        },
      }),
    );
  });

  it("Apply is disabled while a check fails, enabled when ready, and sends year + PIN", async () => {
    const user = userEvent.setup();
    preview.ready = false;
    preview.checks = [
      {
        key: "marked",
        label: "Every active student has an outcome",
        ok: false,
        detail: "4 student(s) have no outcome yet.",
      },
    ];
    const first = show();
    expect(
      await screen.findByText("4 student(s) have no outcome yet."),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Apply promotion" }),
    ).toBeDisabled();
    first.unmount();
    preview = {
      fy: "2025-26",
      toFy: "2026-27",
      ready: true,
      checks: [{ key: "closed", label: "Closed", ok: true, detail: "" }],
    };
    show();
    await user.click(
      await screen.findByRole("button", { name: "Apply promotion" }),
    );
    await user.type(screen.getByLabelText(/Type 2025-26/), "2025-26");
    await user.type(screen.getByLabelText(/Settings PIN/), "4321");
    await user.click(
      screen.getAllByRole("button", { name: "Apply promotion" }).at(-1),
    );
    await waitFor(() =>
      expect(api).toHaveBeenCalledWith("/api/promotion/apply", {
        method: "POST",
        body: { fy: "2025-26", confirmText: "2025-26", pin: "4321" },
      }),
    );
    expect(
      await screen.findByText(/Promotion done: 4 student/),
    ).toBeInTheDocument();
  });

  it("is read-only after it was applied", async () => {
    list.applied = true;
    show();
    expect(
      await screen.findByText(/This screen is now read-only/),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText("Outcome for Asha")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Save draft/ }),
    ).not.toBeInTheDocument();
  });

  it("Principal sees the list but no dropdowns or buttons", async () => {
    mockRole = "principal";
    show();
    expect(await screen.findByText("Asha")).toBeInTheDocument();
    expect(screen.queryByLabelText("Outcome for Asha")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Apply promotion|Save draft/ }),
    ).not.toBeInTheDocument();
  });

  it("shows an error with Retry when the list fails", async () => {
    api.mockImplementation(async (url) => {
      if (url === "/api/session") return sessions;
      throw new Error("Server down");
    });
    show();
    expect(await screen.findByText("Server down")).toBeInTheDocument();
  });
});
