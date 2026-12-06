import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FeeRevisionPanel } from "./FeeRevisionPanel";
import { ToastProvider } from "./ui";

vi.mock("../api/client", () => ({ api: vi.fn() }));
import { api } from "../api/client";

const preview = {
  fy: "2026-27",
  summary: { students: 1, months: 2, upPaise: 20000, downPaise: 0 },
  lateFee: { beforePaise: 0, afterPaise: 5000, studentsAffected: 1 },
  skipped: [],
  skippedCount: 0,
  rows: [
    {
      admissionNo: "A1",
      name: "Asha",
      classKey: "1",
      head: "tuition",
      period: "2026-06",
      dueDate: "2026-06-10",
      previousPaise: 100000,
      newPaise: 110000,
      deltaPaise: 10000,
    },
  ],
  rowsShown: 1,
};
function show() {
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <ToastProvider>
        <FeeRevisionPanel fy="2026-27" />
      </ToastProvider>
    </QueryClientProvider>,
  );
}

describe("Fee revision panel", () => {
  beforeEach(() => {
    api.mockReset();
  });

  it("previews first, then applies exactly what was previewed with a reason and batch id", async () => {
    api.mockImplementation(async (url) =>
      url.endsWith("/preview") ? preview : { fy: "2026-27", applied: 2 },
    );
    show();
    await userEvent.click(
      screen.getByRole("button", { name: "Preview changes" }),
    );
    expect(await screen.findByText(/Asha \(A1\)/)).toBeInTheDocument();
    expect(screen.getByText(/Late fee for 1 student/)).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: /Apply to 2 month/ }),
    );
    const confirm = screen.getByRole("button", { name: "Apply change" });
    expect(confirm).toBeDisabled();
    await userEvent.type(
      screen.getByLabelText(/Reason/),
      "Fee raised for 2026-27",
    );
    await userEvent.click(confirm);
    await waitFor(() => expect(api).toHaveBeenCalledTimes(2));
    const [url, opts] = api.mock.calls[1];
    expect(url).toBe("/api/fee-structure/2026-27/revision/apply");
    expect(opts.body).toMatchObject({
      reason: "Fee raised for 2026-27",
      expect: { months: 2, upPaise: 20000, downPaise: 0 },
    });
    expect(opts.body.batchId.length).toBeGreaterThanOrEqual(8);
  });

  it("says so when nothing needs changing, and offers no apply button", async () => {
    api.mockResolvedValue({
      ...preview,
      summary: { students: 0, months: 0, upPaise: 0, downPaise: 0 },
      rows: [],
      rowsShown: 0,
      lateFee: { beforePaise: 0, afterPaise: 0, studentsAffected: 0 },
    });
    show();
    await userEvent.click(
      screen.getByRole("button", { name: "Preview changes" }),
    );
    expect(await screen.findByText(/Nothing to change/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Apply to/ })).toBeNull();
  });

  it("shows the server's message when the preview fails", async () => {
    api.mockRejectedValue(
      Object.assign(new Error("No fee structure"), {
        code: "NO_FEE_STRUCTURE",
      }),
    );
    show();
    await userEvent.click(
      screen.getByRole("button", { name: "Preview changes" }),
    );
    expect(await screen.findByText(/No fee structure/)).toBeInTheDocument();
  });
});
