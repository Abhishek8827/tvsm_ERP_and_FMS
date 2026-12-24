import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  applyClassSetup,
  getFinancialYear,
  nextFy,
  resetClassSetup,
} from "@erp/shared";
import { ToastProvider } from "../components/ui";
import { StudentForm } from "./StudentForm";

let mockRole = "admin";
vi.mock("../auth/AuthContext", () => ({
  useAuth: () => ({ role: mockRole }),
}));
vi.mock("../api/client", () => ({ api: vi.fn() }));
import { api } from "../api/client";

function show(path, client) {
  return render(
    <QueryClientProvider
      client={
        client ??
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <ToastProvider>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/students/new" element={<StudentForm />} />
            <Route path="/students/:id/edit" element={<StudentForm />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

describe("StudentForm", () => {
  beforeEach(() => {
    mockRole = "admin";
    api.mockReset();
    api.mockRejectedValue(new Error("no fee chart")); // fee-structure lookup is optional here
  });

  it("will not send the form without name and admission number", async () => {
    show("/students/new");
    await userEvent.click(
      await screen.findByRole("button", { name: "Add student" }),
    );
    expect(
      await screen.findByText("Admission number is required"),
    ).toBeInTheDocument();
    expect(screen.getByText("Student name is required")).toBeInTheDocument();
    expect(api).not.toHaveBeenCalledWith("/api/students", expect.anything());
  });

  it("Admin editing sees the saved Aadhaar and bank details", async () => {
    api.mockImplementation(async (path) => {
      if (path === "/api/students/s1")
        return {
          id: "s1",
          admissionNo: "7",
          name: "Asha",
          classKey: "1",
          status: "active",
          aadhaar: "123412349876",
          bankAccount: "55556666",
          ifsc: "SBIN0001",
        };
      throw new Error("no fee chart");
    });
    show("/students/s1/edit");
    expect(await screen.findByDisplayValue("123412349876")).toBeInTheDocument();
    expect(screen.getByDisplayValue("55556666")).toBeInTheDocument();
    expect(screen.getByDisplayValue("SBIN0001")).toBeInTheDocument();
  });

  it("opening Edit again after a save shows the new values, not the old copy", async () => {
    let saved = {
      id: "s1",
      admissionNo: "7",
      name: "Asha",
      classKey: "1",
      status: "active",
    };
    api.mockImplementation(async (path, opts) => {
      if (path === "/api/students/s1" && opts?.method === "PATCH") {
        saved = { ...saved, ...opts.body };
        return saved;
      }
      if (path === "/api/students/s1") return { ...saved };
      throw new Error("no fee chart");
    });
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const first = show("/students/s1/edit", client);
    const name = await screen.findByDisplayValue("Asha");
    await userEvent.clear(name);
    await userEvent.type(name, "Asha Rani");
    await userEvent.click(screen.getByRole("button", { name: /save/i }));
    await vi.waitFor(() =>
      expect(api).toHaveBeenCalledWith(
        "/api/students/s1",
        expect.objectContaining({ method: "PATCH" }),
      ),
    );
    await vi.waitFor(() => expect(saved.name).toBe("Asha Rani"));
    first.unmount();
    show("/students/s1/edit", client);
    expect(await screen.findByDisplayValue("Asha Rani")).toBeInTheDocument();
  });

  it("erasing a box on Edit sends null so the server really clears it", async () => {
    api.mockImplementation(async (path, opts) => {
      if (path === "/api/students/s1" && opts?.method === "PATCH") return {};
      if (path === "/api/students/s1")
        return {
          id: "s1",
          admissionNo: "7",
          name: "Asha",
          classKey: "1",
          status: "active",
          contactNo: "9876543210",
        };
      throw new Error("no fee chart");
    });
    show("/students/s1/edit");
    const box = await screen.findByDisplayValue("9876543210");
    await userEvent.clear(box);
    await userEvent.click(screen.getByRole("button", { name: /save/i }));
    await vi.waitFor(() =>
      expect(api).toHaveBeenCalledWith(
        "/api/students/s1",
        expect.objectContaining({
          method: "PATCH",
          body: expect.objectContaining({ contactNo: null }),
        }),
      ),
    );
  });
});

describe("StudentForm with the school's own classes", () => {
  beforeEach(() => {
    api.mockReset();
    api.mockRejectedValue(new Error("no fee chart"));
    applyClassSetup({
      classes: [
        ...["PG", "NURSERY", "LKG", "UKG", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12"].map((key) => ({ key, enabled: false })),
        { key: "1", label: "Class One", enabled: true, sections: ["A", "B"] },
        { key: "2", enabled: true, sections: [] },
      ],
    }); // prettier-ignore
  });
  afterEach(resetClassSetup);

  it("offers only the classes the school runs, under its own names", async () => {
    show("/students/new");
    const cls = await screen.findByLabelText(/^Class(?! at)/);
    const names = [...cls.querySelectorAll("option")].map((o) => o.textContent);
    expect(names).toEqual(["Class One", "2nd"]); // the first class is preselected
  });
  it("a class with a section list shows a section picker, one without keeps free text", async () => {
    show("/students/new");
    const cls = await screen.findByLabelText(/^Class(?! at)/);
    await userEvent.selectOptions(cls, "1");
    const sec = screen.getByLabelText("Section");
    expect(sec.tagName).toBe("SELECT");
    expect([...sec.querySelectorAll("option")].map((o) => o.textContent)).toEqual(["Choose", "A", "B"]);
    await userEvent.selectOptions(cls, "2");
    expect(screen.getByLabelText("Section").tagName).toBe("INPUT");
  }); // prettier-ignore
});

describe("StudentForm: next-year admission", () => {
  const next = nextFy(getFinancialYear(new Date()));

  it("sends the next session when chosen, and nothing for this session", async () => {
    api.mockReset();
    api.mockResolvedValue({ id: "s9" });
    show("/students/new");
    await userEvent.type(await screen.findByLabelText(/Admission no/), "77");
    await userEvent.type(screen.getByLabelText(/Student name/), "Riya");
    await userEvent.selectOptions(
      screen.getByLabelText("Fees start from"),
      next,
    );
    await userEvent.click(screen.getByRole("button", { name: "Add student" }));
    await vi.waitFor(() =>
      expect(api).toHaveBeenCalledWith(
        "/api/students",
        expect.objectContaining({
          body: expect.objectContaining({ feeStartSession: next }),
        }),
      ),
    );
  });

  it("a Cashier editing a student does not see or send status and fee start", async () => {
    mockRole = "cashier";
    api.mockImplementation(async (path, opts) => {
      if (path === "/api/students/s1" && opts?.method === "PATCH") return {};
      if (path === "/api/students/s1")
        return { id: "s1", admissionNo: "7", name: "Asha", classKey: "1", status: "active", contactNo: "9876543210" }; // prettier-ignore
      throw new Error("no fee chart");
    });
    show("/students/s1/edit");
    const box = await screen.findByDisplayValue("9876543210");
    expect(screen.queryByText("Status")).toBeNull();
    expect(screen.queryByLabelText("Fees start from")).toBeNull();
    await userEvent.clear(box);
    await userEvent.type(box, "9123456789");
    await userEvent.click(screen.getByRole("button", { name: /save/i }));
    await vi.waitFor(() => expect(api).toHaveBeenCalledWith("/api/students/s1", expect.anything())); // prettier-ignore
    const body = api.mock.calls.find((c) => c[1]?.method === "PATCH")[1].body;
    expect(body.status).toBeUndefined();
    expect(body.feeStartSession).toBeUndefined();
    expect(body.inactiveReason).toBeUndefined();
  });
});
