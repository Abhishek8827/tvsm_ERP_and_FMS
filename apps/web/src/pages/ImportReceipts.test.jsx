import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "../components/ui";
import { ImportReceipts } from "./ImportReceipts";

vi.mock("../api/client", () => ({ api: vi.fn() }));
import { api } from "../api/client";

const base = {
  committed: false, kind: 'school', fy: '2026-27', rowsInFile: 5, receiptsInFile: 4, ready: 3,
  created: 0, alreadyImported: 1, totalPaise: 450000, cancelled: [], notices: [], errorCount: 0, errors: [],
}; // prettier-ignore
const file = new File(["x"], "receipts.xlsx");
function show(kind = "school") {
  return render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <ToastProvider>
        <MemoryRouter initialEntries={[`/data-import/receipts/${kind}`]}>
          <Routes>
            <Route
              path="/data-import/receipts/:kind"
              element={<ImportReceipts />}
            />
          </Routes>
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
}
async function pick(user) {
  await user.upload(screen.getByLabelText("Excel file"), file);
}

describe("Import receipts screen", () => {
  beforeEach(() => {
    api.mockReset();
  });

  it("school and transport have their own title; Check file stays off until a file is chosen", async () => {
    const first = show("transport");
    expect(
      screen.getByRole("heading", { name: "Import Transport Receipts" }),
    ).toBeInTheDocument();
    first.unmount();
    show("school");
    expect(
      screen.getByRole("heading", { name: "Import School Receipts" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Check file" })).toBeDisabled();
  });

  it("Check file saves nothing: it asks the server with commit=false and shows counts and money", async () => {
    const user = userEvent.setup();
    api.mockResolvedValue(base);
    show();
    await pick(user);
    await user.click(screen.getByRole("button", { name: "Check file" }));
    expect(await screen.findByText("Ready to import")).toBeInTheDocument();
    expect(api).toHaveBeenCalledWith(
      "/api/receipt-import?kind=school&commit=false",
      {
        method: "POST",
        file,
      },
    );
    expect(screen.getByText("₹4,500")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Import 3 receipts" }),
    ).toBeEnabled();
  });

  it("lists every problem row, cancelled numbers and bank notices", async () => {
    const user = userEvent.setup();
    api.mockResolvedValue({
      ...base, errorCount: 2, cancelled: [2769, 2770],
      notices: ['No active bank account named IDFC.'],
      errors: [{ row: 12, message: 'Receipt 7: SCH. NO. 999 is not in the system' }, { row: 40, message: 'Date "13/112026" is not a date' }],
    }); // prettier-ignore
    show();
    await pick(user);
    await user.click(screen.getByRole("button", { name: "Check file" }));
    expect(
      await screen.findByText(/SCH. NO. 999 is not in the system/),
    ).toBeInTheDocument();
    expect(screen.getByText(/is not a date/)).toBeInTheDocument();
    expect(screen.getByText(/2769, 2770/)).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("IDFC");
    expect(screen.getByText("2 problems will be left out")).toBeInTheDocument();
  });

  it("Import asks for confirmation first, then sends commit=true and shows success", async () => {
    const user = userEvent.setup();
    api.mockResolvedValueOnce(base).mockResolvedValueOnce({
      ...base,
      committed: true,
      created: 3,
      ready: 3,
    });
    show();
    await pick(user);
    await user.click(screen.getByRole("button", { name: "Check file" }));
    await user.click(
      await screen.findByRole("button", { name: "Import 3 receipts" }),
    );
    expect(api).toHaveBeenCalledTimes(1); // nothing saved by just opening the dialog
    await user.click(screen.getByRole("button", { name: "Import receipts" }));
    await waitFor(() =>
      expect(api).toHaveBeenLastCalledWith(
        "/api/receipt-import?kind=school&commit=true",
        {
          method: "POST",
          file,
        },
      ),
    );
    expect(await screen.findByText("Import finished")).toBeInTheDocument();
    expect(screen.getByText("3 receipt(s) imported.")).toBeInTheDocument();
  });

  it("nothing ready: says so and offers no Import button; already-imported is explained", async () => {
    const user = userEvent.setup();
    api.mockResolvedValue({ ...base, ready: 0, alreadyImported: 4 });
    show();
    await pick(user);
    await user.click(screen.getByRole("button", { name: "Check file" }));
    expect(await screen.findByText("Nothing to import")).toBeInTheDocument();
    expect(
      screen.getByText("These receipts are already imported."),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /^Import \d/ }),
    ).not.toBeInTheDocument();
  });

  it("a server error is shown and nothing is claimed as imported", async () => {
    const user = userEvent.setup();
    api.mockRejectedValue(new Error("No school receipt sheet was found."));
    show();
    await pick(user);
    await user.click(screen.getByRole("button", { name: "Check file" }));
    expect(
      await screen.findByText(/No school receipt sheet was found/),
    ).toBeInTheDocument();
    expect(screen.queryByText("Import finished")).not.toBeInTheDocument();
  });
});
