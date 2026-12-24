import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "./ui";
import { ClassTeachersCard } from "./ClassTeachersCard";

vi.mock("../api/client", () => ({ api: vi.fn() }));
import { api } from "../api/client";

const classes = [
  { key: "5", label: "5th", enabled: true, sections: ["A", "B"] },
  { key: "6", label: "6th", enabled: true, sections: [] },
  { key: "7", label: "7th", enabled: false, sections: [] },
];
const staff = { rows: [{ id: "e1", name: "Mrs Rao", empCode: "T-07" }, { id: "e2", name: "Mr Das" }] }; // prettier-ignore

function show(assigned = []) {
  api.mockImplementation(async (url, opts) => {
    if (opts?.method === "PUT") return {};
    if (url === "/api/class-teachers") return { rows: assigned };
    return staff;
  });
  return render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      {" "}
      {/* prettier-ignore */}
      <ToastProvider>
        <ClassTeachersCard classes={classes} />
      </ToastProvider>
    </QueryClientProvider>,
  );
}

describe("Class teachers card", () => {
  beforeEach(() => api.mockReset());
  it("one picker per section, one for a class without sections, none for a class that is off", async () => {
    show([{ classKey: "5", section: "A", employeeId: "e1", employeeName: "Mrs Rao", employeeActive: true }]); // prettier-ignore
    expect(await screen.findByLabelText("5th - A")).toHaveValue("e1");
    expect(screen.getByLabelText("5th - B")).toHaveValue("");
    expect(screen.getByLabelText("6th")).toHaveValue("");
    expect(screen.queryByLabelText(/7th/)).toBeNull();
  });
  it("choosing a teacher saves at once; choosing none removes", async () => {
    show([{ classKey: "5", section: "A", employeeId: "e1", employeeName: "Mrs Rao", employeeActive: true }]); // prettier-ignore
    await userEvent.selectOptions(
      await screen.findByLabelText("5th - B"),
      "e2",
    );
    await waitFor(
      () =>
      expect(api).toHaveBeenCalledWith("/api/class-teachers", { method: "PUT", body: { classKey: "5", section: "B", employeeId: "e2" } }), // prettier-ignore
    );
    await userEvent.selectOptions(screen.getByLabelText("5th - A"), "");
    await waitFor(
      () =>
      expect(api).toHaveBeenCalledWith("/api/class-teachers", { method: "PUT", body: { classKey: "5", section: "A", employeeId: null } }), // prettier-ignore
    );
  });
  it("shows the server's words when a teacher already has another section", async () => {
    show();
    api.mockImplementation(async (url, opts) => {
      if (opts?.method === "PUT")
        throw Object.assign(new Error("This teacher is already the class teacher of another section. Remove that first."), { status: 409 }); // prettier-ignore
      return url === "/api/class-teachers" ? { rows: [] } : staff;
    });
    await userEvent.selectOptions(
      await screen.findByLabelText("5th - B"),
      "e1",
    );
    expect(await screen.findByText(/already the class teacher of another section/)).toBeInTheDocument(); // prettier-ignore
  });
});
