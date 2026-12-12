import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "../components/ui";
import { bonafideHtml, tcHtml } from "../lib/certificateHtml";
import { BonafideCertificate } from "./BonafideCertificate";
import { TransferCertificate } from "./TransferCertificate";

vi.mock("../api/client", () => ({
  api: vi.fn(),
  newIdempotencyKey: () => "key-test-12345",
}));
vi.mock("../lib/printHtml", () => ({ printHtml: vi.fn(async () => {}) }));
let mockRole = "admin";
vi.mock("../auth/AuthContext", () => ({ useAuth: () => ({ role: mockRole }) }));
import { api } from "../api/client";
import { printHtml } from "../lib/printHtml";

const snapshot = {
  admissionNo: '412', name: 'Aarav Sharma', motherName: 'Sunita', fatherName: 'Rajesh',
  dob: '2014-03-14', dobInWords: 'Fourteenth March Two Thousand Fourteen', nationality: 'Indian',
  category: 'General', firstAdmissionDate: '2019-07-04', firstAdmissionClass: '1st', lastClass: '7',
  lastClassInWords: '7 (Seventh)', section: 'A', duesPaidUpto: 'September 2026', feeConcession: 'None',
}; // prettier-ignore
const entered = {
  lastExam: 'Annual 2025-26, Passed', failedInSameClass: 'No', subjects: 'English',
  qualifiedForPromotion: 'Yes, to next class', workingDays: 220, daysPresent: 198, ncc: 'Not applicable',
  games: 'Kabaddi', conduct: 'Very Good', dateOfApplication: '2026-10-12', dateOfIssue: '2026-10-13',
  reason: 'Parent Request', remarks: 'None',
}; // prettier-ignore
const tc = (o = {}) => ({ id: 't1', fy: '2026-27', slNo: 143, bookNo: '7', studentId: 's1', snapshot, entered, duesOverride: null, status: 'issued', duplicateCount: 0, ...o }); // prettier-ignore
const tcList = { rows: [tc()], total: 1, page: 1, pageSize: 25 };
const student = { id: 's1', name: 'Aarav Sharma', admissionNo: '412', classKey: '7', section: 'A', status: 'active' }; // prettier-ignore
const draft = (o = {}) => ({
  fy: '2026-27', today: '2026-10-13', existingTc: null, student: { id: 's1', status: 'active' },
  snapshot, pen: '', aparId: '', missing: [], pendingPaise: 0, duesPaidUpto: 'September 2026',
  bookNo: '7', nextSl: 143,
  defaults: { qualifiedForPromotion: 'Yes, to next class', ncc: 'Not applicable', games: 'Not applicable', remarks: 'None', dateOfIssue: '2026-10-13', dateOfApplication: '2026-10-13' },
  ...o,
}); // prettier-ignore

function show(path = "/", kind = "tc") {
  const Page = kind === "tc" ? TransferCertificate : BonafideCertificate;
  return render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <ToastProvider>
        <MemoryRouter initialEntries={[path]}>
          <Page />
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
}
function route(map) {
  api.mockImplementation(async (url, opts) => {
    const hit = Object.entries(map).find(([k]) => String(url).startsWith(k));
    if (!hit) throw new Error(`unexpected ${opts?.method ?? "GET"} ${url}`);
    return typeof hit[1] === "function" ? hit[1](url, opts) : hit[1];
  });
}
const fill = async (user, label, value) => {
  const el = screen.getByLabelText(label);
  await user.clear(el);
  await user.type(el, value);
};

const openIssued = (user) =>
  user.click(screen.getByRole("tab", { name: "Issued" }));
// Search for the student on the "Issue" tab and choose them (no second search box).
const pickStudent = async (user) => {
  await user.type(await screen.findByLabelText(/Find student/), "Aarav");
  await user.click(await screen.findByRole("button", { name: /Aarav Sharma/ }));
};

describe("Certificate pages: Admin", () => {
  beforeEach(() => {
    api.mockReset();
    mockRole = "admin";
  });

  it("the Admin lands on the Issue tab with a working student search; there is no Requests tab", async () => {
    const user = userEvent.setup();
    route({ "/api/students?": { rows: [student], total: 1 } });
    show();
    expect(
      await screen.findByRole("tab", { name: "Issue Transfer Certificate" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: /Requests/ })).toBeNull();
    expect(screen.queryByRole("tab", { name: "Settings" })).toBeNull();
    await user.type(screen.getByLabelText(/Find student/), "Aarav");
    expect(
      await screen.findByRole("button", { name: /Aarav Sharma/ }),
    ).toBeInTheDocument();
    expect(api).toHaveBeenCalledWith(
      expect.stringContaining("/api/students?pageSize=8&q=Aarav"),
    );
  });

  it('Issued: first print is "Print original" (then a duplicate), with Cancel', async () => {
    const user = userEvent.setup();
    const calls = [];
    route({
      "/api/students?": { rows: [], total: 0 },
      "/api/tc?": {
        rows: [
          tc({ originalPrinted: false }),
          tc({ id: "t2", slNo: 144, originalPrinted: true }),
        ],
        total: 2,
      },
      "/api/tc/t1/print": (url) => {
        calls.push(url);
        return tc({ originalPrinted: true, copyNo: null });
      },
      "/api/tc/t2/print": (url) => {
        calls.push(url);
        return tc({
          id: "t2",
          slNo: 144,
          originalPrinted: true,
          duplicateCount: 1,
          copyNo: 1,
        });
      },
    });
    show();
    await openIssued(user);
    const rows = await screen.findAllByRole("row", { name: /Aarav/ });
    expect(within(rows[0]).getByText("Not printed yet")).toBeInTheDocument();
    expect(
      within(rows[0]).getByRole("button", { name: "Cancel" }),
    ).toBeInTheDocument();
    await user.click(
      within(rows[0]).getByRole("button", { name: "Print original" }),
    );
    await vi.waitFor(() => expect(printHtml).toHaveBeenCalledTimes(1));
    expect(printHtml.mock.calls[0][0].html).not.toContain("DUPLICATE");
    await user.click(
      within(rows[1]).getByRole("button", { name: "Print duplicate" }),
    );
    await vi.waitFor(() => expect(printHtml).toHaveBeenCalledTimes(2));
    expect(printHtml.mock.calls[1][0].html).toContain("DUPLICATE COPY 1");
    expect(calls).toEqual(["/api/tc/t1/print", "/api/tc/t2/print"]);
  });

  it("with no dues: fills the form, validates, then issues ONE certificate with an Idempotency-Key", async () => {
    const user = userEvent.setup();
    const posts = [];
    route({
      "/api/students?": { rows: [student], total: 1 },
      "/api/tc/draft/s1": draft(),
      "/api/tc?": tcList,
      "/api/tc": (url, opts) => {
        posts.push({ url, ...opts });
        return tc();
      },
    });
    show();
    await pickStudent(user);
    expect(await screen.findByText(/No fee dues pending/)).toBeInTheDocument();
    // empty compulsory fields stop the Admin before any request is sent
    await user.click(screen.getByRole("button", { name: "Issue certificate" }));
    expect(
      await screen.findByText("Last exam and result is required"),
    ).toBeInTheDocument();
    expect(posts).toHaveLength(0);
    await fill(user, /9\. Annual exam/, "Annual 2025-26, Passed");
    await fill(user, /11\. Subjects/, "English, Hindi");
    await fill(user, /15\. Working days/, "220");
    await fill(user, /16\. Days present/, "198");
    await user.click(screen.getByRole("button", { name: "Issue certificate" }));
    expect(await screen.findByText(/Issued\./)).toBeInTheDocument();
    expect(posts).toHaveLength(1);
    expect(posts[0].url).toBe("/api/tc");
    expect(posts[0].idempotencyKey).toBe("key-test-12345");
    expect(posts[0].body).toMatchObject({
      studentId: 's1', bookNo: '7', workingDays: 220, daysPresent: 198, conduct: 'Good', reason: 'Parent Request',
    }); // prettier-ignore
    expect(posts[0].body.duesOverrideReason).toBeUndefined();
    // lands on the Issued list; nothing was printed yet
    expect(
      await screen.findByLabelText("Search issued TCs"),
    ).toBeInTheDocument();
    expect(printHtml).not.toHaveBeenCalled();
  });

  it("with dues pending: shows the amount and needs a reason before it will issue", async () => {
    const user = userEvent.setup();
    const posts = [];
    route({
      "/api/students?": { rows: [student], total: 1 },
      '/api/tc/draft/s1': draft({
        pendingPaise: 150000,
        unpaid: [
          { period: '2026-04', dueDate: '2026-04-15', duePaise: 150000, lateFeePaise: 0, items: [{ head: 'tuition', duePaise: 150000 }] },
        ],
      }), // prettier-ignore
      "/api/tc?": tcList,
      "/api/tc": (url, opts) => {
        posts.push(opts);
        return tc();
      },
    });
    show();
    await pickStudent(user);
    expect(
      await screen.findByText(/Fees are still due: ₹1,500/),
    ).toBeInTheDocument();
    // the Admin can see WHICH month and head is unpaid
    const unpaid = screen.getByRole("table", { name: "Unpaid months" });
    expect(within(unpaid).getByText("2026-04")).toBeInTheDocument();
    expect(within(unpaid).getByText(/tuition ₹1,500/)).toBeInTheDocument();
    await fill(user, /9\. Annual exam/, "Passed");
    await fill(user, /11\. Subjects/, "English");
    await fill(user, /15\. Working days/, "220");
    await fill(user, /16\. Days present/, "198");
    await user.click(screen.getByRole("button", { name: "Issue certificate" }));
    expect(await screen.findByText(/Write the reason/)).toBeInTheDocument();
    expect(posts).toHaveLength(0);
    await fill(
      user,
      /Reason to issue the TC with dues pending/,
      "Principal allowed",
    );
    await user.click(screen.getByRole("button", { name: "Issue certificate" }));
    await screen.findByText(/Issued\./);
    expect(posts[0].body.duesOverrideReason).toBe("Principal allowed");
  });

  it("asks for details the record lacks", async () => {
    const user = userEvent.setup();
    route({
      "/api/students?": { rows: [student], total: 1 },
      "/api/tc/draft/s1": draft({
        snapshot: { ...snapshot, firstAdmissionDate: null },
        missing: [
          { key: "firstAdmissionDate", label: "Date of first admission" },
        ],
      }),
    });
    show();
    await pickStudent(user);
    await screen.findByText(/No fee dues pending/);
    await fill(user, /9\. Annual exam/, "Passed");
    await fill(user, /11\. Subjects/, "English");
    await fill(user, /15\. Working days/, "220");
    await fill(user, /16\. Days present/, "198");
    await user.click(screen.getByRole("button", { name: "Issue certificate" }));
    expect(
      await screen.findByText("Date of first admission is required"),
    ).toBeInTheDocument();
  });

  it("shows the server's refusal when the server refuses (no success message)", async () => {
    const user = userEvent.setup();
    route({
      "/api/students?": { rows: [student], total: 1 },
      "/api/tc/draft/s1": draft(),
      "/api/tc": () => {
        throw Object.assign(
          new Error("A Transfer Certificate is already issued."),
          { status: 409 },
        );
      },
    });
    show();
    await pickStudent(user);
    await screen.findByText(/No fee dues pending/);
    await fill(user, /9\. Annual exam/, "Passed");
    await fill(user, /11\. Subjects/, "English");
    await fill(user, /15\. Working days/, "220");
    await fill(user, /16\. Days present/, "198");
    await user.click(screen.getByRole("button", { name: "Issue certificate" }));
    expect(await screen.findByText(/already issued/)).toBeInTheDocument();
    expect(screen.queryByText(/Issued\./)).toBeNull();
  });

  it("a student who already has a TC gets no form", async () => {
    const user = userEvent.setup();
    route({
      "/api/students?": { rows: [student], total: 1 },
      "/api/tc/draft/s1": draft({ existingTc: { id: "t1", slNo: 143 } }),
    });
    show();
    await pickStudent(user);
    expect(await screen.findByText(/already issued/)).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Issue certificate" }),
    ).toBeNull();
  });

  it("Bonafide: Admin issues only for active students, purpose required", async () => {
    const user = userEvent.setup();
    const posts = [];
    route({
      "/api/students?status=active": { rows: [student], total: 1 },
      "/api/bonafide?": { rows: [], total: 0 },
      "/api/bonafide": (url, opts) => {
        posts.push(opts);
        return { id: "b1", number: "BON/FY2026-27/001" };
      },
    });
    show("/", "bonafide");
    await pickStudent(user);
    await user.click(screen.getByRole("button", { name: "Issue certificate" }));
    expect(await screen.findByText("Write the purpose")).toBeInTheDocument();
    expect(posts).toHaveLength(0);
    await user.type(screen.getByLabelText(/Purpose/), "Passport");
    await user.click(screen.getByRole("button", { name: "Issue certificate" }));
    expect(await screen.findByText(/Issued\./)).toBeInTheDocument();
    expect(posts[0].body).toMatchObject({
      studentId: "s1",
      purpose: "Passport",
    });
    expect(posts[0].idempotencyKey).toBe("key-test-12345");
  });

  it("Bonafide Issued: original then duplicate", async () => {
    const user = userEvent.setup();
    const bon = {
      id: 'b1', number: 'BON/FY2026-27/001', studentId: 's1', originalPrinted: false,
      snapshot: { admissionNo: '412', name: 'Aarav Sharma', fatherName: 'Rajesh', gender: 'MALE', classKey: '7', section: 'A', dob: '2014-03-14' },
      academicYear: '2026-27', purpose: 'Passport', dateOfIssue: '2026-10-13', status: 'issued', duplicateCount: 0,
    }; // prettier-ignore
    route({
      "/api/bonafide?": { rows: [bon], total: 1 },
      "/api/bonafide/b1/print": { ...bon, originalPrinted: true, copyNo: null },
    });
    show("/", "bonafide");
    await openIssued(user);
    await user.click(
      await screen.findByRole("button", { name: "Print original" }),
    );
    await vi.waitFor(() => expect(printHtml).toHaveBeenCalledTimes(1));
    expect(printHtml.mock.calls[0][0].html).toContain("BON/FY2026-27/001");
  });

  it("Bonafide Issued: Admin cancels with a reason; a cancelled one has no print or cancel", async () => {
    const user = userEvent.setup();
    const bon = {
      id: 'b1', number: 'BON/FY2026-27/001', studentId: 's1', originalPrinted: true,
      snapshot: { admissionNo: '412', name: 'Aarav Sharma', fatherName: 'Rajesh', gender: 'MALE', classKey: '7', section: 'A', dob: '2014-03-14' },
      academicYear: '2026-27', purpose: 'Passport', dateOfIssue: '2026-10-13', status: 'issued', duplicateCount: 0,
    }; // prettier-ignore
    const sent = [];
    route({
      "/api/bonafide?": {
        rows: [
          bon,
          {
            ...bon,
            id: "b2",
            number: "BON/FY2026-27/002",
            status: "cancelled",
            cancelReason: "Wrong name",
          },
        ],
        total: 2,
      },
      "/api/bonafide/b1/cancel": (url, opts) => {
        sent.push(opts.body);
        return { ...bon, status: "cancelled", cancelReason: opts.body.reason };
      },
    });
    show("/", "bonafide");
    await openIssued(user);
    const rows = await screen.findAllByRole("row", { name: /Aarav/ });
    expect(within(rows[1]).getByText("Cancelled")).toBeInTheDocument();
    expect(
      within(rows[1]).queryByRole("button", { name: /print|cancel/i }),
    ).toBeNull();
    await user.click(within(rows[0]).getByRole("button", { name: "Cancel" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByRole("textbox"), "Name was wrong");
    await user.click(
      within(dialog).getByRole("button", { name: "Cancel this Bonafide" }),
    );
    await vi.waitFor(() =>
      expect(sent).toEqual([{ reason: "Name was wrong" }]),
    );
  });

  it("shows empty and error states (with retry)", async () => {
    const user = userEvent.setup();
    route({ "/api/tc?": { rows: [], total: 0 } });
    const a = show();
    await openIssued(user);
    expect(
      await screen.findByText("No Transfer Certificates issued yet"),
    ).toBeInTheDocument();
    a.unmount();
    api.mockReset();
    api.mockRejectedValue(new Error("Server down"));
    show();
    await openIssued(user);
    expect(await screen.findByText(/Server down/)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Try again" }),
    ).toBeInTheDocument();
  });
});

describe("Certificate pages: TC and Bonafide are separate pages", () => {
  it("the Bonafide page lists issued bonafides only and has no TC tab", async () => {
    mockRole = "principal";
    api.mockReset();
    route({ "/api/bonafide?": { rows: [], total: 0 } });
    show("/", "bonafide");
    expect(
      await screen.findByRole("heading", { name: "Bonafide Certificate" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("tab", { name: /Transfer Certificates/ }),
    ).toBeNull();
    expect(
      await screen.findByText("No Bonafide certificates issued yet"),
    ).toBeInTheDocument();
  });
});

describe("Certificate pages: Principal and Cashier only look", () => {
  beforeEach(() => {
    api.mockReset();
    printHtml.mockClear();
  });
  for (const who of ["principal", "cashier"])
    it(`the ${who} sees the Issued list only: no issue tab, no print, no cancel`, async () => {
      mockRole = who;
      const user = userEvent.setup();
      route({ "/api/tc?": tcList });
      show();
      expect(screen.queryByRole("tab", { name: /^Issue / })).toBeNull();
      expect(screen.queryByLabelText(/Find student/)).toBeNull();
      const issued = await screen.findByRole("row", { name: /Aarav/ });
      for (const n of ["Print original", "Print duplicate", "Cancel"])
        expect(within(issued).queryByRole("button", { name: n })).toBeNull();
      await user.click(within(issued).getByRole("button", { name: "View" }));
      expect(
        await screen.findByTitle("Certificate preview"),
      ).toBeInTheDocument();
    });
});

describe("certificate print HTML", () => {
  it("TC has 23 fields, no image except the logo, blank sign lines and the right footer", () => {
    const html = tcHtml(tc());
    expect(html.match(/<tr>/g)).toHaveLength(23);
    expect(html).toContain("Sl. No.: <b>0143</b>");
    expect(html).toContain(
      "14/03/2014 · Fourteenth March Two Thousand Fourteen",
    );
    expect(html).toContain("Fee dues were checked and cleared before issue.");
    expect(html).toContain("Original copy");
    expect(html.match(/<img/g)).toHaveLength(1); // only the school logo, never a signature or seal
    expect(html).not.toContain("DUPLICATE");
  });
  it("a duplicate is marked; a TC issued with dues does not claim they were cleared", () => {
    const html = tcHtml(tc({ duesOverride: { reason: "x", duePaise: 1 } }), {
      copyNo: 2,
    });
    expect(html).toContain("DUPLICATE COPY 2");
    expect(html).not.toContain("cleared");
  });
  it("escapes names so typed text cannot inject markup", () => {
    const html = tcHtml(tc({ snapshot: { ...snapshot, name: "<b>X</b>" } }));
    expect(html).not.toContain("<b>X</b></td>");
    expect(html).toContain("&lt;B&gt;X&lt;/B&gt;");
  });
  it("Bonafide wording follows the school format", () => {
    const html = bonafideHtml({
      number: 'BON/FY2026-27/001', academicYear: '2026-27', purpose: 'Passport', dateOfIssue: '2026-10-13',
      snapshot: { admissionNo: '412', name: 'Aarav Sharma', fatherName: 'Rajesh', gender: 'MALE', classKey: '7', section: 'A', dob: '2014-03-14' },
    }); // prettier-ignore
    expect(html).toContain("son of");
    expect(html).toContain("14 Mar 2014");
    expect(html).toContain("13 Oct 2026");
    expect(html).toContain("Class <b>7th-A</b>");
  });
});
