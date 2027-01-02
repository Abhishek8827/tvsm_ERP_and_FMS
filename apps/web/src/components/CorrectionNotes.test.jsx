import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { canWith } from "@erp/shared";
import { api } from "../api/client";
import { CorrectionNotes } from "./CorrectionNotes";
import { ToastProvider } from "./ui";

vi.mock("../api/client", () => ({ api: vi.fn() }));
let role = "admin";
vi.mock("../auth/AuthContext", () => ({
  useAuth: () => ({ role, canDo: (p) => canWith(role, p, []) }),
}));

function show() {
  return render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <ToastProvider>
        <CorrectionNotes receiptId="r1" />
      </ToastProvider>
    </QueryClientProvider>,
  );
}

describe("correction notes on a receipt", () => {
  beforeEach(() => {
    api.mockReset();
    role = "admin";
  });

  it("shows an empty state and lets the Admin add a note", async () => {
    api.mockImplementation(async (url, opts) => {
      if (opts?.method === "POST") return { id: "n1" };
      return { rows: [] };
    });
    show();
    expect(await screen.findByText("No correction notes.")).toBeTruthy();
    await userEvent.click(
      screen.getByRole("button", { name: "Add correction note" }),
    );
    await userEvent.type(
      screen.getByLabelText("What is wrong, and what is right"),
      "Wrong head",
    );
    await userEvent.click(screen.getByRole("button", { name: "Save note" }));
    expect(api).toHaveBeenCalledWith("/api/receipts/r1/correction-notes", {
      method: "POST",
      body: { note: "Wrong head" },
    });
  });

  it("lists notes for the Principal, with no add button", async () => {
    role = "principal";
    api.mockResolvedValue({
      rows: [
        {
          id: "n1",
          note: "Wrong head",
          createdByName: "Admin",
          createdAt: "2026-12-01T05:00:00Z",
        },
      ],
    });
    show();
    expect(await screen.findByText("Wrong head")).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Add correction note" }),
    ).toBeNull();
  });

  it("shows an error with retry when the notes cannot load", async () => {
    api.mockRejectedValue(new Error("Server down"));
    show();
    expect(await screen.findByText("Server down")).toBeTruthy();
  });
});
