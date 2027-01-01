import { describe, expect, it } from "vitest";
import {
  BOTTOM_NAV_PRIORITY,
  NAV_ITEMS,
  bottomNavKeys,
  navForRole,
  navLayoutForRole,
} from "./roles.js";
describe("navForRole", () => {
  it("cashier never sees admin-only screens (the fee chart is view-only for cashier)", () => {
    const keys = navForRole("cashier").map((n) => n.key);
    expect(keys).toContain("collect-fee");
    expect(keys).toContain("fee-structure");
    expect(keys).not.toContain("day-close");
    for (const forbidden of [
      "data-import",
      "users-settings",
      "audit-log",
      "approvals",
    ]) {
      expect(keys).not.toContain(forbidden);
    }
  });
  it("principal is read-only: no approvals inbox and no data-entry screens", () => {
    const keys = navForRole("principal").map((n) => n.key);
    expect(keys).not.toContain("approvals");
    expect(keys).toContain("fee-structure"); // view only
    for (const forbidden of ["collect-fee", "data-import", "users-settings"]) {
      expect(keys).not.toContain(forbidden);
    }
  });
  it("Admin can collect fees too, like the Cashier", () => {
    expect(navForRole("admin").map((n) => n.key)).toContain("collect-fee");
  });
  it("everyone can open TC & Bonafide (only the Admin can make them)", () => {
    for (const r of ["admin", "principal", "cashier"])
      expect(navForRole(r).map((n) => n.key)).toContain("transfer-certificate");
  });
  it("the Admin has the approvals inbox (Cashier cancellation requests)", () => {
    expect(navForRole("admin").map((n) => n.key)).toContain("approvals");
  });
});

describe("navLayoutForRole", () => {
  it("Dashboard first, categories in a fixed order, every link appears exactly once", () => {
    for (const r of ["admin", "principal", "cashier"]) {
      const layout = navLayoutForRole(r);
      expect(layout[0].item.key).toBe("dashboard");
      const keys = layout.flatMap((e) =>
        e.type === "link" ? [e.item.key] : e.items.map((i) => i.key),
      );
      expect(keys.sort()).toEqual(
        navForRole(r)
          .map((n) => n.key)
          .sort(),
      );
    }
  });
  it("a category with one link for that role is a plain link; Admin gets eight categories (System Settings stands alone as a link)", () => {
    const cashier = navLayoutForRole("cashier");
    expect(
      cashier.find((e) => e.type === "group" && e.key === "administration"),
    ).toBeUndefined();
    expect(
      cashier.find((e) => e.type === "link" && e.item.key === "fee-structure"),
    ).toBeTruthy();
    const admin = navLayoutForRole("admin")
      .filter((e) => e.type === "group")
      .map((e) => e.key);
    expect(admin).toEqual([
      "fees",
      "admissions",
      "students",
      "examination",
      "staff",
      "money",
      "reports",
      "administration",
    ]);
    // Admission Management stays a category even with one link (New Admissions), for the Cashier too.
    const cashierGroups = cashier
      .filter((e) => e.type === "group")
      .map((e) => e.key);
    expect(cashierGroups).toContain("admissions");
  });
});

describe("sidebar labels", () => {
  it('the bank page is called just "Bank & Cash"', () => {
    const labels = JSON.stringify(navLayoutForRole("admin"));
    expect(labels).toContain("Bank & Cash");
    expect(labels).not.toContain("Bank & Cash Management");
  });
});

describe("planned modules", () => {
  it("are flagged soon, and only the planned ones", () => {
    const soon = NAV_ITEMS.filter((i) => i.soon).map((i) => i.label);
    expect(soon.sort()).toEqual(
      [
        "Admit Cards",
        "Attendance Management",
        "Marks Entry",
        "Results",
        "Time Table",
      ].sort(),
    );
  });
  it("New Admissions lives in Admission Management and Reports is called MIS", () => {
    expect(NAV_ITEMS.find((i) => i.key === "new-admissions").group).toBe(
      "admissions",
    );
    expect(NAV_ITEMS.find((i) => i.path === "/reports").label).toBe("MIS");
  });
});

describe("bottomNavKeys (phone bottom bar)", () => {
  const sidebar = (role) => navForRole(role).map((i) => i.key);

  it("gives each role only pages from its own sidebar, at most four", () => {
    for (const role of Object.keys(BOTTOM_NAV_PRIORITY)) {
      const keys = bottomNavKeys(role, sidebar(role));
      expect(keys.length).toBeGreaterThan(0);
      expect(keys.length).toBeLessThanOrEqual(4);
      for (const k of keys) expect(sidebar(role)).toContain(k);
    }
  });

  it("puts the most used pages first for the cashier and the accountant", () => {
    expect(bottomNavKeys("cashier", sidebar("cashier"))).toEqual([
      "dashboard",
      "collect-fee",
      "receipts",
      "students",
    ]);
    expect(bottomNavKeys("accountant", sidebar("accountant"))).toEqual([
      "dashboard",
      "fees-receipts",
      "expense-vouchers",
      "cashbook",
    ]);
  });

  it("skips a favourite the role cannot open and fills from the sidebar", () => {
    const keys = bottomNavKeys("teacher", ["dashboard", "students", "payroll"]);
    expect(keys).toEqual(["dashboard", "students", "payroll"]);
  });

  it("an unknown role just gets the start of its sidebar", () => {
    expect(bottomNavKeys("nobody", ["a", "b", "c", "d", "e"])).toEqual([
      "a",
      "b",
      "c",
      "d",
    ]);
  });
});
