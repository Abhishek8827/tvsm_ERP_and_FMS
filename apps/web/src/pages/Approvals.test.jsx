import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "../components/ui";
import { Approvals } from "./Approvals";

vi.mock("../api/client", () => ({ api: vi.fn() }));
import { api } from "../api/client";

function show() {
  return render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <ToastProvider>
        <MemoryRouter>
          <Approvals />
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

describe("Approvals", () => {
  beforeEach(() => {
    api.mockReset();
    api.mockImplementation(async () => ({ total: 0, rows: [] }));
  });

  it("has no receipt cancellation card any more (cancelling is direct, same day), and never asks for cancellation requests", async () => {
    show();
    expect(await screen.findByText("Approvals")).toBeInTheDocument();
    expect(screen.queryByText("Receipt cancellations")).toBeNull();
    expect(screen.queryByText("Expense vouchers")).toBeNull();
    expect(
      api.mock.calls.some((c) =>
        String(c[0]).includes("receipt-cancellations"),
      ),
    ).toBe(false);
  });
});
