import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "../components/ui";
import { FeeStructure } from "./FeeStructure";

vi.mock("../api/client", () => ({ api: vi.fn() }));
vi.mock("../auth/AuthContext", () => ({ useAuth: () => ({ role: mockRole }) }));
import { api } from "../api/client";

let mockRole = "admin";

const chart = {
  draft: true,
  classFees: [
    { classKey: "1", monthlyTuitionPaise: 100000, admissionPaise: 200000 },
  ],
  formFeePaise: 10000,
  dueDay: 15,
  graceDays: 10,
  villages: [{ name: "SIWAL", monthlyPaise: 70000 }],
};
function show() {
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <ToastProvider>
        <FeeStructure />
      </ToastProvider>
    </QueryClientProvider>,
  );
}

describe("Fee structure screen", () => {
  beforeEach(() => {
    api.mockReset();
    mockRole = "admin";
  });

  it("shows the chart in rupees and saves edits as integer paise", async () => {
    api.mockImplementation(async (url, opts) =>
      opts?.method === "PUT" ? chart : chart,
    );
    show();
    const tuition = await screen.findByLabelText(/monthly tuition/);
    expect(tuition).toHaveValue("1000.00");
    await userEvent.clear(tuition);
    await userEvent.type(tuition, "1100.50");
    await userEvent.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() =>
      expect(api.mock.calls.some((c) => c[1]?.method === "PUT")).toBe(true),
    );
    const put = api.mock.calls.find((c) => c[1]?.method === "PUT");
    expect(put[1].body.classFees[0].monthlyTuitionPaise).toBe(110050);
    expect(put[1].body.villages[0]).toEqual({
      name: "SIWAL",
      monthlyPaise: 70000,
    });
  });

  it("refuses a bad amount without calling the server", async () => {
    api.mockResolvedValue(chart);
    show();
    const tuition = await screen.findByLabelText(/monthly tuition/);
    await userEvent.clear(tuition);
    await userEvent.type(tuition, "abc");
    await userEvent.click(screen.getByRole("button", { name: "Save draft" }));
    expect(await screen.findByText("Enter a valid amount")).toBeInTheDocument();
    expect(api.mock.calls.some((c) => c[1]?.method === "PUT")).toBe(false);
  });

  it("tells the Admin what to do when no chart exists", async () => {
    api.mockImplementation(async () => {
      await Promise.resolve();
      const e = new Error("not found");
      e.status = 404;
      throw e;
    });
    show();
    expect(await screen.findByText(/No fee structure for/)).toBeInTheDocument();
  });

  it("shows an error with a retry button when loading fails", async () => {
    api.mockImplementation(async () => {
      await Promise.resolve();
      const e = new Error("server down");
      e.status = 500;
      throw e;
    });
    show();
    expect(await screen.findByText("server down")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Try again" }),
    ).toBeInTheDocument();
  });

  it("Cashier and Principal see the chart read-only: no Save button, fields disabled", async () => {
    mockRole = "principal";
    api.mockResolvedValue(chart);
    show();
    const tuition = await screen.findByLabelText(/monthly tuition/);
    expect(tuition).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Save draft" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Add village" })).toBeNull();
    expect(screen.getByText(/View only/)).toBeInTheDocument();
  });

  it("shows TVSM's rules for a chart saved the old way and sends them back unchanged", async () => {
    api.mockImplementation(async () => chart);
    show();
    await screen.findByLabelText(/monthly tuition/);
    expect(screen.getByLabelText("Jun")).toBeChecked();
    expect(screen.getByLabelText("Apr")).not.toBeChecked();
    await userEvent.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() =>
      expect(api.mock.calls.some((c) => c[1]?.method === "PUT")).toBe(true),
    );
    const body = api.mock.calls.find((c) => c[1]?.method === "PUT")[1].body;
    expect(body.billingMonths).toEqual([6, 7, 8, 9, 10, 11, 12, 1, 2, 3]);
    expect(body).not.toHaveProperty("lateFeePaise");
  });

  it("sets the school and bus late fee apart and saves them as paise", async () => {
    api.mockImplementation(async () => chart);
    show();
    await screen.findByLabelText(/monthly tuition/);
    fireEvent.change(screen.getByLabelText(/Late fee, school/), {
      target: { value: "50" },
    });
    fireEvent.change(screen.getByLabelText(/Late fee, bus/), {
      target: { value: "30" },
    });
    await userEvent.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() =>
      expect(api.mock.calls.some((c) => c[1]?.method === "PUT")).toBe(true),
    );
    const body = api.mock.calls.find((c) => c[1]?.method === "PUT")[1].body;
    expect(body.lateFeeSchoolPaise).toBe(5000);
    expect(body.lateFeeTransportPaise).toBe(3000);
  });

  it("a late fee amount that is not money is refused before saving", async () => {
    api.mockImplementation(async () => chart);
    show();
    await screen.findByLabelText(/monthly tuition/);
    fireEvent.change(screen.getByLabelText(/Late fee, school/), {
      target: { value: "abc" },
    });
    await userEvent.click(screen.getByRole("button", { name: "Save draft" }));
    expect(await screen.findAllByText("Enter a valid amount")).not.toHaveLength(
      0,
    );
    expect(api.mock.calls.some((c) => c[1]?.method === "PUT")).toBe(false);
  });

  it("saves other months", async () => {
    api.mockImplementation(async () => chart);
    show();
    await screen.findByLabelText(/monthly tuition/);
    await userEvent.click(screen.getByLabelText("Apr"));
    await userEvent.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() =>
      expect(api.mock.calls.some((c) => c[1]?.method === "PUT")).toBe(true),
    );
    const body = api.mock.calls.find((c) => c[1]?.method === "PUT")[1].body;
    expect(body.billingMonths[0]).toBe(4);
    expect(body.billingMonths).toHaveLength(11);
  });

  it("will not save with no month chosen", async () => {
    api.mockImplementation(async () => ({ ...chart, billingMonths: [6] }));
    show();
    await screen.findByLabelText(/monthly tuition/);
    await userEvent.click(screen.getByLabelText("Jun"));
    await userEvent.click(screen.getByRole("button", { name: "Save draft" }));
    expect(
      await screen.findByText("Choose at least one month"),
    ).toBeInTheDocument();
    expect(api.mock.calls.some((c) => c[1]?.method === "PUT")).toBe(false);
  });
});

describe("Fee structure: extra fee heads", () => {
  beforeEach(() => {
    api.mockReset();
    mockRole = "admin";
  });
  const put = () =>
    api.mock.calls.find((c) => c[1]?.method === "PUT")?.[1].body;

  it("adds a head, fills every class, and saves amounts as paise", async () => {
    api.mockResolvedValue(chart);
    show();
    await screen.findByLabelText(/monthly tuition/);
    await userEvent.click(
      screen.getByRole("button", { name: "Add a fee head" }),
    );
    await userEvent.type(screen.getByLabelText("Name"), "Lab Fee");
    await userEvent.type(
      screen.getByLabelText(/Same amount for every class/),
      "200",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Fill all classes" }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(put()).toBeDefined());
    expect(put().customHeads).toEqual([
      {
        label: "Lab Fee",
        receipt: "school",
        active: true,
        months: [],
        classAmounts: [{ classKey: "1", monthlyPaise: 20000 }],
      },
    ]);
  });

  it("a new head can start from a chosen month and bill only ticked months", async () => {
    api.mockResolvedValue(chart);
    show();
    await screen.findByLabelText(/monthly tuition/);
    await userEvent.click(
      screen.getByRole("button", { name: "Add a fee head" }),
    );
    await userEvent.type(screen.getByLabelText("Name"), "Lab Fee");
    await userEvent.selectOptions(
      screen.getByLabelText("Start billing from"),
      "2026-09",
    );
    await userEvent.click(screen.getByLabelText("July 2026"));
    await userEvent.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(put()).toBeDefined());
    const head = put().customHeads[0];
    expect(head.fromPeriod).toBe("2026-09");
    expect(head.months).not.toContain("2026-07");
    expect(head.months).toContain("2026-06");
  });

  it("switching a saved head on again needs a start month", async () => {
    api.mockResolvedValue({
      ...chart,
      customHeads: [
        {
          key: "x_lab",
          label: "Lab Fee",
          receipt: "school",
          active: false,
          fromPeriod: "2026-08",
          classAmounts: [{ classKey: "1", monthlyPaise: 20000 }],
        },
      ],
    });
    show();
    await screen.findByLabelText(/monthly tuition/);
    await userEvent.click(screen.getByLabelText(/Billing is on/));
    await userEvent.click(screen.getByRole("button", { name: "Save draft" }));
    expect(
      await screen.findByText("Choose the month this head starts from"),
    ).toBeInTheDocument();
    expect(put()).toBeUndefined();
  });

  it("will not save a head with no name", async () => {
    api.mockResolvedValue(chart);
    show();
    await screen.findByLabelText(/monthly tuition/);
    await userEvent.click(
      screen.getByRole("button", { name: "Add a fee head" }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Save draft" }));
    expect(await screen.findByText(/Write a name/)).toBeInTheDocument();
    expect(put()).toBeUndefined();
  });

  it("a saved head keeps its key, can be switched off and cannot be removed", async () => {
    api.mockResolvedValue({
      ...chart,
      customHeads: [
        {
          key: "x_lab",
          label: "Lab Fee",
          receipt: "transport",
          active: true,
          fromPeriod: "2026-08",
          classAmounts: [{ classKey: "1", monthlyPaise: 20000 }],
        },
      ],
    });
    show();
    await screen.findByLabelText(/monthly tuition/);
    expect(screen.getByText(/Billed from August 2026/)).toBeInTheDocument();
    expect(
      screen.getByText(/Only students who use the bus/),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Remove this new head/ }),
    ).toBeNull();
    await userEvent.click(screen.getByLabelText(/Billing is on/));
    await userEvent.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(put()).toBeDefined());
    expect(put().customHeads[0]).toMatchObject({
      key: "x_lab",
      active: false,
      receipt: "transport",
    });
  });

  it("the Cashier sees the heads but cannot add one", async () => {
    mockRole = "cashier";
    api.mockResolvedValue({ ...chart, customHeads: [] });
    show();
    await screen.findByLabelText(/monthly tuition/);
    expect(screen.queryByRole("button", { name: "Add a fee head" })).toBeNull();
  });
});

describe("Fee structure: standard fee heads", () => {
  beforeEach(() => {
    api.mockReset();
    mockRole = "admin";
  });
  const put = () =>
    api.mock.calls.find((c) => c[1]?.method === "PUT")?.[1].body;

  it("shows the four names and saves a new name and an off switch", async () => {
    api.mockResolvedValue({
      ...chart,
      headSettings: {
        tuition: { label: "Tuition Fees", active: true },
        transport: { label: "Transport Fees", active: true },
        admission: { label: "Admission Fees", active: true },
        form: { label: "Form Fees", active: true },
      },
    });
    show();
    await screen.findByLabelText("Tuition Fees - name");
    const name = screen.getByLabelText("Tuition Fees - name");
    await userEvent.clear(name);
    await userEvent.type(name, "Monthly Fee");
    await userEvent.click(screen.getByLabelText("Form Fees is on"));
    await userEvent.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(put()).toBeDefined());
    expect(put().headSettings).toEqual({
      tuition: { label: "Monthly Fee", active: true },
      transport: { label: "Transport Fees", active: true },
      admission: { label: "Admission Fees", active: true },
      form: { label: "Form Fees", active: false },
    });
  });
  it("will not save an empty name", async () => {
    api.mockResolvedValue(chart);
    show();
    const name = await screen.findByLabelText("Tuition Fees - name");
    await userEvent.clear(name);
    await userEvent.click(screen.getByRole("button", { name: "Save draft" }));
    expect(await screen.findByText(/Write a name/)).toBeInTheDocument();
    expect(put()).toBeUndefined();
  });
  it("the Cashier can see the names but not change them", async () => {
    mockRole = "cashier";
    api.mockResolvedValue(chart);
    show();
    expect(await screen.findByLabelText("Tuition Fees - name")).toBeDisabled();
  });
});

describe("Fee structure: fees by stream", () => {
  beforeEach(() => {
    api.mockReset();
    mockRole = "admin";
  });
  const put = () =>
    api.mock.calls.find((c) => c[1]?.method === "PUT")?.[1].body;
  const withStreams = {
    ...chart,
    classFees: [
      ...chart.classFees,
      { classKey: "11", monthlyTuitionPaise: 100000, admissionPaise: 500000 },
    ],
    streamFees: [{ classKey: "11", stream: "SCIENCE", head: "tuition", paise: 150000 }],
    customHeads: [
      { key: "x_exam", label: "Exam Fee", receipt: "school", active: true, fromPeriod: "2026-08", classAmounts: [] },
    ],
  }; // prettier-ignore

  it("shows saved stream amounts and saves a new one, in paise", async () => {
    api.mockResolvedValue(withStreams);
    show();
    const sci = await screen.findByLabelText(
      "11th Science Monthly tuition (₹)",
    );
    expect(sci).toHaveValue("1500.00");
    const exam = screen.getByLabelText("11th Science Exam Fee (₹)");
    await userEvent.type(exam, "250");
    await userEvent.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(put()).toBeDefined());
    expect(put().streamFees).toEqual(
      expect.arrayContaining([
        { classKey: "11", stream: "SCIENCE", head: "tuition", paise: 150000 },
        { classKey: "11", stream: "SCIENCE", head: "x_exam", paise: 25000 },
      ]),
    );
    expect(put().streamFees).toHaveLength(2);
  });
  it("an empty box sends nothing, so the stream pays the class amount", async () => {
    api.mockResolvedValue({ ...withStreams, streamFees: [] });
    show();
    await screen.findByLabelText("11th Arts Monthly tuition (₹)");
    await userEvent.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(put()).toBeDefined());
    expect(put().streamFees).toEqual([]);
  });
  it("is not shown when the school has no class 11 or 12 row", async () => {
    api.mockResolvedValue(chart);
    show();
    await screen.findByLabelText(/monthly tuition/);
    expect(screen.queryByText("Fees by stream (11th and 12th)")).toBeNull();
  });
  it("the Cashier cannot type in it", async () => {
    mockRole = "cashier";
    api.mockResolvedValue(withStreams);
    show();
    expect(
      await screen.findByLabelText("11th Arts Monthly tuition (₹)"),
    ).toBeDisabled();
  });
});

describe("Fee structure: draft, finalize and change", () => {
  beforeEach(() => {
    api.mockReset();
    mockRole = "admin";
  });
  const posts = () =>
    api.mock.calls.filter((c) => c[1]?.method === "POST").map((c) => c[0]);
  const missing = async (_url, opts) => {
    if (opts?.method === "POST") return chart;
    const e = new Error("not found");
    e.status = 404;
    throw e;
  };

  it("offers to copy last year or start blank, with no developer command", async () => {
    api.mockImplementation(missing);
    show();
    const copy = await screen.findByRole("button", { name: /Copy from/ });
    expect(document.body.textContent).not.toMatch(/pnpm|fees:seed/);
    await userEvent.click(copy);
    await waitFor(() => expect(posts()[0]).toMatch(/\/copy$/));
  });

  it("starts a blank draft that cannot be finalized before it is saved", async () => {
    api.mockImplementation(missing);
    show();
    await userEvent.click(
      await screen.findByRole("button", { name: "Start blank" }),
    );
    expect(screen.getByText("Draft")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Finalize" })).toBeDisabled();
  });

  it("finalizes a saved draft, but not while there are unsaved edits", async () => {
    api.mockImplementation(async () => chart);
    show();
    const tuition = await screen.findByLabelText(/monthly tuition/);
    const finalize = screen.getByRole("button", { name: "Finalize" });
    expect(finalize).toBeEnabled();
    await userEvent.type(tuition, "1");
    expect(finalize).toBeDisabled();
  });

  it("locked fees: change, see who is affected, give a reason, apply", async () => {
    api.mockImplementation(async (url) => {
      if (url.endsWith("/change/preview"))
        return {
          summary: { students: 1, months: 1, upPaise: 10000, downPaise: 0 },
          skipped: [],
          skippedCount: 0,
          rowsShown: 1,
          rows: [
            {
              admissionNo: "7",
              name: "Asha",
              head: "form",
              period: "once",
              previousPaise: 10000,
              newPaise: 20000,
            },
          ],
        };
      if (url.endsWith("/change/apply")) return { applied: 1 };
      return { ...chart, draft: false };
    });
    show();
    const tuition = await screen.findByLabelText(/monthly tuition/);
    expect(tuition).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "Change fees" }));
    expect(tuition).toBeEnabled();
    await userEvent.selectOptions(
      screen.getByLabelText("Apply the change from"),
      "2026-09",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "See what changes" }),
    );
    expect(await screen.findByText("Asha (7)")).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "Apply and lock" }),
    );
    expect(
      screen.getByText(/Earlier months are not changed\./),
    ).toBeInTheDocument();
    await userEvent.type(
      screen.getByLabelText("Reason (required)"),
      "Management decision",
    );
    const buttons = screen.getAllByRole("button", { name: "Apply and lock" });
    await userEvent.click(buttons.at(-1));
    await waitFor(() =>
      expect(posts().some((u) => u.endsWith("/change/apply"))).toBe(true),
    );
    const body = api.mock.calls.find((c) => c[0].endsWith("/change/apply"))[1]
      .body;
    expect(body.expect).toEqual({ months: 1, upPaise: 10000, downPaise: 0 });
    expect(body.fromPeriod).toBe("2026-09");
    const asked = api.mock.calls.find((c) =>
      c[0].endsWith("/change/preview"),
    )[1].body;
    expect(asked.fromPeriod).toBe("2026-09");
  });
});
