import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "../components/ui";
import { EmployeeForm, checkEmployee } from "./EmployeeForm";

vi.mock("../api/client", () => ({ api: vi.fn() }));
import { api } from "../api/client";

function show(path = "/employees/new") {
  return render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <ToastProvider>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/employees/new" element={<EmployeeForm />} />
            <Route path="/employees/:id/edit" element={<EmployeeForm />} />
            <Route path="/employees/:id" element={<p>PROFILE PAGE</p>} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
}
const type = (label, text) =>
  userEvent.type(screen.getByLabelText(new RegExp(`^${label}`)), text);
async function fillRequired() {
  await type("Name", "Sunita Verma");
  await type("e-Time employee code", "101");
  await type("Designation", "PRT");
  await type("Monthly gross salary", "25000");
}

beforeEach(() => {
  api.mockReset();
});

describe("checkEmployee", () => {
  const ok = { empCode: "1", name: "A", designation: "PRT", joiningDate: "2024-07-01", phone: "", aadhaar: "", pan: "", gross: "25000", fromMonth: "2024-07" }; // prettier-ignore
  it("passes a complete form", () =>
    expect(checkEmployee(ok, false)).toEqual({}));
  it("Aadhaar must be 12 digits, PAN 10 characters, phone 10 digits", () => {
    expect(
      checkEmployee({ ...ok, aadhaar: "1234" }, false).aadhaar,
    ).toBeTruthy();
    expect(checkEmployee({ ...ok, pan: "ABCDE12345" }, false).pan).toBeTruthy();
    expect(checkEmployee({ ...ok, phone: "98765" }, false).phone).toBeTruthy();
    expect(
      checkEmployee(
        {
          ...ok,
          aadhaar: "123456789012",
          pan: "abcde1234f",
          phone: "9876543210",
        },
        false,
      ),
    ).toEqual({});
  });
  it("the joining salary is required only when adding", () => {
    expect(checkEmployee({ ...ok, gross: "" }, false).gross).toBeTruthy();
    expect(checkEmployee({ ...ok, gross: "0" }, false).gross).toBeTruthy();
    expect(checkEmployee({ ...ok, gross: "" }, true)).toEqual({});
  });
});

describe("Add employee", () => {
  it("empty form shows what is missing and sends nothing", async () => {
    show();
    await userEvent.click(screen.getByRole("button", { name: "Add employee" }));
    expect(await screen.findByText("Name is required")).toBeInTheDocument();
    expect(
      screen.getByText("e-Time employee code is required"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Enter the monthly gross salary"),
    ).toBeInTheDocument();
    expect(api).not.toHaveBeenCalled();
  });

  it("sends salary in paise with the month, capital PAN, and opens the profile", async () => {
    api.mockResolvedValue({ id: "e9" });
    show();
    await fillRequired();
    await type("PAN$", "abcde1234f");
    await type("Aadhaar number", "123456789012");
    await userEvent.click(
      screen.getByRole("checkbox", { name: "ESIC applies to this employee" }),
    );
    await userEvent.click(screen.getByRole("checkbox", { name: "Photo" }));
    await userEvent.click(screen.getByRole("button", { name: "Add employee" }));
    expect(await screen.findByText("PROFILE PAGE")).toBeInTheDocument();
    const [url, opts] = api.mock.calls[0];
    expect(url).toBe("/api/employees");
    expect(opts.method).toBe("POST");
    expect(opts.body).toMatchObject({
      empCode: "101", name: "Sunita Verma", designation: "PRT", group: "teaching",
      grossPaise: 2500000, pan: "ABCDE1234F", aadhaar: "123456789012", esicApplies: true, documents: ["photo"],
    }); // prettier-ignore
    expect(opts.body.fromMonth).toMatch(/^\d{4}-\d{2}$/);
    expect(opts.body).not.toHaveProperty("gross");
  });

  it("a duplicate e-Time code from the server shows on that field and stays on the form", async () => {
    api.mockRejectedValue(Object.assign(new Error("This e-Time employee code is already used."), { fields: { empCode: "Already used by another employee" } })); // prettier-ignore
    show();
    await fillRequired();
    await userEvent.click(screen.getByRole("button", { name: "Add employee" }));
    expect(
      await screen.findByText("Already used by another employee"),
    ).toBeInTheDocument();
    expect(screen.queryByText("PROFILE PAGE")).toBeNull();
  });

  it("a double-click sends only one request", async () => {
    let release;
    api.mockImplementation(() => new Promise((r) => (release = r)));
    show();
    await fillRequired();
    const btn = screen.getByRole("button", { name: "Add employee" });
    await userEvent.dblClick(btn);
    expect(api).toHaveBeenCalledTimes(1);
    release({ id: "e9" });
  });
});

describe("Edit employee", () => {
  const emp = { id: "e1", empCode: "101", name: "Sunita Verma", designation: "PRT", group: "teaching", joiningDate: "2024-07-01T00:00:00.000Z", esicApplies: false, documents: ["photo"], status: "active", salary: [{ id: "s1" }], pan: "ABCDE1234F" }; // prettier-ignore
  it("loads the employee, hides the joining salary, and saves only the details", async () => {
    api.mockImplementation(async (url, o) =>
      o?.method === "PATCH" ? { id: "e1" } : emp,
    );
    show("/employees/e1/edit");
    expect(await screen.findByDisplayValue("Sunita Verma")).toBeInTheDocument();
    expect(screen.queryByLabelText(/Monthly gross salary/)).toBeNull();
    expect(screen.getByRole("checkbox", { name: "Photo" })).toBeChecked();
    await userEvent.clear(screen.getByLabelText(/^Designation/));
    await userEvent.type(screen.getByLabelText(/^Designation/), "TGT");
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("PROFILE PAGE")).toBeInTheDocument();
    const patch = api.mock.calls.find((c) => c[1]?.method === "PATCH");
    expect(patch[0]).toBe("/api/employees/e1");
    expect(patch[1].body.designation).toBe("TGT");
    for (const k of ["grossPaise", "fromMonth", "salary", "status", "id"])
      expect(patch[1].body).not.toHaveProperty(k);
  });
  it("shows an error with Retry when the employee cannot load", async () => {
    api.mockRejectedValue(new Error("Not found"));
    show("/employees/e1/edit");
    expect(await screen.findByText("Not found")).toBeInTheDocument();
  });
});
