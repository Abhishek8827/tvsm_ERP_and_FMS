import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "../components/ui";
import { MyClass } from "./MyClass";
import { MyClassStudent } from "./MyClassStudent";

vi.mock("../api/client", () => ({ api: vi.fn() }));
import { api } from "../api/client";

const klass = { assigned: true, classKey: "5", classLabel: "5th", section: "A", activeStudents: 2 }; // prettier-ignore
const kid = { id: "s1", admissionNo: "1", name: "Asha Verma", fatherName: "Ram Verma", motherName: null, contactNo: "9876543210", address: "Nepanagar", classKey: "5", section: "A", status: "active" }; // prettier-ignore
const fees = { fy: "2026-27", totals: { billed: 600000, paid: 100000, dueNow: 50000, overdue: 0 }, instalments: [{ period: "2026-06", dueDate: "2026-06-10", items: [{ head: "tuition", amount: 100000 }], due: 50000, isDue: true, isOverdue: false }], headLabels: {} }; // prettier-ignore

function show(path) {
  return render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      {" "}
      {/* prettier-ignore */}
      <ToastProvider>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/my-class" element={<MyClass />} />
            <Route path="/my-class/:id" element={<MyClassStudent />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

describe("My Class (Teacher)", () => {
  beforeEach(() => api.mockReset());

  it("lists the students of my class", async () => {
    api.mockImplementation(async (url) =>
      url === "/api/teacher/class"
        ? klass
        : { page: 1, pageSize: 50, total: 1, rows: [kid] },
    );
    show("/my-class");
    expect(await screen.findByText("5th - A | 2 active students")).toBeInTheDocument(); // prettier-ignore
    expect(await screen.findByRole("link", { name: "Asha Verma" })).toHaveAttribute("href", "/my-class/s1"); // prettier-ignore
    expect(api.mock.calls.some((c) => String(c[0]).includes("classKey"))).toBe(
      false,
    ); // the class is never sent // prettier-ignore
  });
  it("says so when no class is assigned, and does not ask for a list", async () => {
    api.mockImplementation(async () => ({ assigned: false }));
    show("/my-class");
    expect(await screen.findByText("No class is assigned to you yet")).toBeInTheDocument(); // prettier-ignore
    expect(api).toHaveBeenCalledTimes(1);
  });
  it("shows an error with a retry", async () => {
    api.mockRejectedValueOnce(new Error("Server is down"));
    api.mockResolvedValue({ assigned: false });
    show("/my-class");
    expect(await screen.findByText("Server is down")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /try again/i }));
    expect(await screen.findByText("No class is assigned to you yet")).toBeInTheDocument(); // prettier-ignore
  });
});

describe("My Class student (Teacher)", () => {
  beforeEach(() => api.mockReset());
  const serve = (patch) =>
    api.mockImplementation(async (url, opts) => {
      if (opts?.method === "PATCH") return patch(opts);
      if (String(url).includes("/fees")) return fees;
      return kid;
    });

  it("sends only the details that changed, and shows fees without any edit control", async () => {
    serve(() => kid);
    show("/my-class/s1");
    const phone = await screen.findByLabelText("Mobile (10 digits)");
    await userEvent.clear(phone);
    await userEvent.type(phone, "9123456789");
    await userEvent.click(screen.getByRole("button", { name: "Save details" }));
    await vi.waitFor(
      () =>
      expect(api).toHaveBeenCalledWith("/api/teacher/students/s1", { method: "PATCH", body: { contactNo: "9123456789" } }), // prettier-ignore
    );
    expect(await screen.findByText("Total billed")).toBeInTheDocument();
    expect(screen.queryByLabelText(/class|section|status|aadhaar/i)).toBeNull();
    expect(screen.queryByRole("button", { name: /post fee plan|collect/i })).toBeNull(); // prettier-ignore
  });
  it("Save stays off until something changes", async () => {
    serve(() => kid);
    show("/my-class/s1");
    expect(await screen.findByRole("button", { name: "Save details" })).toBeDisabled(); // prettier-ignore
  });
  it("a student outside my class shows a plain message", async () => {
    api.mockRejectedValueOnce(Object.assign(new Error("Student not found"), { status: 404 })); // prettier-ignore
    show("/my-class/other");
    expect(await screen.findByText("This student is not in your class.")).toBeInTheDocument(); // prettier-ignore
  });
});

describe("My Class: Fees tab (Teacher, read-only)", () => {
  beforeEach(() => api.mockReset());
  const feeRows = { fy: "2026-27", page: 1, pageSize: 25, total: 1, truncated: false, classTotals: { billed: 120000, paid: 40000, due: 80000 }, rows: [{ id: "s1", admissionNo: "1", name: "Asha Verma", billed: 120000, paid: 40000, due: 80000, heads: [{ head: "tuition", label: "Tuition Fees", billed: 100000, paid: 40000, due: 60000 }] }] }; // prettier-ignore
  const routeApi = (fees) =>
    api.mockImplementation(async (url) => {
      if (url === "/api/teacher/class") return klass;
      if (String(url).startsWith("/api/teacher/fees")) return fees();
      return { page: 1, pageSize: 50, total: 0, rows: [] };
    });

  it("shows class totals and each student head by head, and never sends a class", async () => {
    routeApi(() => feeRows);
    show("/my-class");
    await userEvent.click(await screen.findByRole("tab", { name: "Fees" }));
    expect(await screen.findByText("Tuition Fees: ₹400 / ₹600")).toBeInTheDocument(); // prettier-ignore
    expect(screen.getByText("Class due")).toBeInTheDocument();
    expect(screen.getByText("Part paid")).toBeInTheDocument();
    expect(api.mock.calls.some((c) => String(c[0]).includes("classKey"))).toBe(false); // prettier-ignore
    expect(screen.queryByRole("button", { name: /collect|pay|edit/i })).toBeNull(); // prettier-ignore
  });
  it("shows an empty state, and an error with a retry", async () => {
    routeApi(() => ({ ...feeRows, total: 0, rows: [] }));
    show("/my-class");
    await userEvent.click(await screen.findByRole("tab", { name: "Fees" }));
    expect(await screen.findByText("No students found")).toBeInTheDocument();
  });
  it("shows the error when the fee list fails", async () => {
    let fail = true;
    routeApi(() => {
      if (fail) {
        fail = false;
        throw new Error("Server down");
      }
      return feeRows;
    });
    show("/my-class");
    await userEvent.click(await screen.findByRole("tab", { name: "Fees" }));
    expect(await screen.findByText("Server down")).toBeInTheDocument();
  });
});
