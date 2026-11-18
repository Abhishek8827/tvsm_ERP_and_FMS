import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "../components/ui";
import { DataImport } from "./DataImport";

vi.mock("../api/client", async (orig) => ({ ...(await orig()), api: vi.fn() }));
import { api } from "../api/client";

const view = () =>
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <ToastProvider>
        <MemoryRouter>
          <DataImport />
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );

describe("Data Import", () => {
  beforeEach(() => {
    api.mockReset();
    URL.createObjectURL = vi.fn(() => "blob:x");
    URL.revokeObjectURL = vi.fn();
  });

  it("four import cards; students and old fees also offer a sample, the receipt imports use your own sheet", async () => {
    api.mockResolvedValue({ total: 0, rows: [] });
    view();
    for (const n of [
      "Import Students",
      "Import Old Fees",
      "Import School Receipts",
      "Import Transport Receipts",
    ])
      expect(screen.getByRole("heading", { name: n })).toBeInTheDocument();
    const links = screen.getAllByRole("link", { name: /Open Import/ });
    expect(links.map((l) => l.getAttribute("href"))).toEqual([
      "/data-import/students",
      "/data-import/old-fees",
      "/data-import/receipts/school",
      "/data-import/receipts/transport",
    ]);
    expect(
      screen.getAllByRole("button", { name: /Download Sample/ }),
    ).toHaveLength(2);
    expect(screen.queryByText("Soon")).toBeNull();
    // no "Step 1 / Step 2" tags: the imports are separate jobs
    expect(screen.queryByText(/Step \d/)).toBeNull();
  });

  it("Recent Imports lists real audit entries (who, when, how many); empty says so", async () => {
    api.mockResolvedValue({
      total: 2,
      rows: [
        {
          id: "r1",
          at: "2026-11-10T05:00:00Z",
          userName: "Abhishek",
          entity: "student_import",
          newValue: { rowsInFile: 602, created: 600, updated: 2, skipped: 0 },
        },
        {
          id: "r2",
          at: "2026-11-10T06:00:00Z",
          userName: "Abhishek",
          entity: "old_dues_import",
          newValue: { fy: "2026-27", charges: 480, skipped: 3 },
        },
      ],
    });
    view();
    const rows = await screen.findAllByRole("row");
    expect(within(rows[1]).getByText("600")).toBeInTheDocument();
    expect(
      within(rows[1]).getByText(/2 updated, 0 skipped of 602 rows/),
    ).toBeInTheDocument();
    expect(within(rows[2]).getByText("Old Fees")).toBeInTheDocument();
    expect(within(rows[2]).getByText("480")).toBeInTheDocument();
    expect(api).toHaveBeenCalledWith(
      expect.stringContaining("entity=student_import,old_dues_import"),
    );
  });

  it("shows an empty state when nothing was imported yet", async () => {
    api.mockResolvedValue({ total: 0, rows: [] });
    view();
    expect(await screen.findByText("No imports yet")).toBeInTheDocument();
  });

  it("Download Sample fetches the template file from the server", async () => {
    api.mockImplementation(async (url) =>
      String(url).startsWith("/api/audit-log")
        ? { total: 0, rows: [] }
        : new Blob(["x"]),
    );
    view();
    await userEvent.click(
      screen.getAllByRole("button", { name: /Download Sample/ })[0],
    );
    await waitFor(() =>
      expect(api).toHaveBeenCalledWith("/api/students/import-template", {
        blob: true,
      }),
    );
  });
});
