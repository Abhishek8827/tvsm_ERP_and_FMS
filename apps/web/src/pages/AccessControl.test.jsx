import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "../components/ui";
import { AccessControl } from "./AccessControl";

vi.mock("../api/client", () => ({ api: vi.fn() }));
import { api } from "../api/client";

const rules = (on = false) => ({
  rules: [
    { key: "cashier.student.write", label: "Cashier can add and edit students", role: "cashier", enabled: on }, // prettier-ignore
    { key: "accountant.employee.write", label: "Accountant can edit staff records", role: "accountant", enabled: false }, // prettier-ignore
  ],
});
function show() {
  return render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      {" "}
      {/* prettier-ignore */}
      <ToastProvider>
        <AccessControl />
      </ToastProvider>
    </QueryClientProvider>,
  );
}

describe("Access control screen", () => {
  beforeEach(() => api.mockReset());
  it("shows the switches and saves a change", async () => {
    api.mockImplementation(async (url, opts) =>
      opts?.method === "PUT"
        ? { key: "cashier.student.write", enabled: true }
        : rules(),
    );
    show();
    const sw = await screen.findByRole("switch", { name: "Cashier can add and edit students" }); // prettier-ignore
    expect(sw).not.toBeChecked();
    await userEvent.click(sw);
    expect(api).toHaveBeenCalledWith(
      "/api/access-rules/cashier.student.write",
      {
        method: "PUT",
        body: { enabled: true },
      },
    );
    expect(await screen.findByText(/Saved/)).toBeInTheDocument();
  });
  it("shows an error with a retry when loading fails", async () => {
    api.mockRejectedValueOnce(new Error("Server is down"));
    api.mockResolvedValue(rules());
    show();
    expect(await screen.findByText("Server is down")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /try again/i }));
    expect(
      await screen.findByRole("switch", { name: /Cashier can add/ }),
    ).toBeInTheDocument();
  });
});
