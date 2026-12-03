import { describe, expect, it } from "vitest";
import { allSlipsHtml, salarySlipHtml } from "./salarySlipHtml.js";

const row = (o = {}) => ({
  employeeId: "e1", empCode: "2", name: "Sunita <Verma>", group: "teaching", designation: "PRT", bankLast4: "9012",
  summary: {
    daysInMonth: 31, fullDays: 24, halfDays: 1, absentDays: 1, leaveDays: 0, lcCount: 2, clUsed: 1, deductionDays: 2,
    grossPaise: 3000000, earnedPaise: 2806500, esiPaise: 21100, clEncashPaise: 0, advancesPaise: 100000, extrasPaise: 50000,
    netPaise: 2735400,
  },
  ...o,
}); // prettier-ignore

describe("salary slip", () => {
  it("shows the employee, month, attendance, every amount and the net in words", () => {
    const h = salarySlipHtml(row(), "2026-10");
    expect(h).toContain("Salary Slip - October 2026");
    expect(h).toContain("Sunita &lt;Verma&gt;"); // never raw HTML from a name
    expect(h).toContain("PRT");
    expect(h).toContain("Teachers");
    expect(h).toContain("XXXXXX9012");
    expect(h).not.toContain("123456789012");
    expect(h).toContain("₹30,000.00"); // gross
    expect(h).toContain("₹28,065.00"); // earned
    expect(h).toContain("₹27,354.00"); // net
    expect(h).toContain(
      "Rupees Twenty Seven Thousand Three Hundred Fifty Four only",
    );
    expect(h).toContain("Less: ESIC");
    expect(h).toContain("Less: advances");
    expect(h).toContain("Add: extras");
  });
  it("leaves out lines that are zero", () => {
    const h = salarySlipHtml(
      row({
        summary: {
          ...row().summary,
          esiPaise: 0,
          advancesPaise: 0,
          extrasPaise: 0,
        },
      }),
      "2026-10",
    );
    expect(h).not.toContain("Less: ESIC");
    expect(h).not.toContain("Less: advances");
    expect(h).not.toContain("Add: extras");
  });
  it("shows the March casual-leave payout", () => {
    expect(
      salarySlipHtml(
        row({ summary: { ...row().summary, clEncashPaise: 300000 } }),
        "2027-03",
      ),
    ).toContain("Add: unused casual leave paid");
  });
  it("a missing bank account shows a dash; a negative net has no words", () => {
    const h = salarySlipHtml(
      row({ bankLast4: null, summary: { ...row().summary, netPaise: -1000 } }),
      "2026-10",
    );
    expect(h).not.toContain("XXXXXX");
    expect(h).not.toContain("Rupees");
  });
  it("all slips: one section each, and people with no amount are skipped", () => {
    const h = allSlipsHtml(
      [
        row(),
        row({ name: "B" }),
        row({ name: "C", summary: { ...row().summary, netPaise: null } }),
      ],
      "2026-10",
    );
    expect(h.match(/class="slip"/g)).toHaveLength(2);
  });
});
