import { describe, expect, it } from "vitest";
import {
  PERMISSIONS,
  PERMISSION_NAMES,
  can,
  rolesWith,
} from "./permissions.js";
import { ASSIGNABLE_ROLES, NAV_ITEMS, ROLES, navForRole } from "./roles.js";

describe("roles", () => {
  it("has the five school roles, all assignable", () => {
    expect(ROLES).toEqual([
      "admin",
      "principal",
      "cashier",
      "accountant",
      "teacher",
    ]);
    expect(ASSIGNABLE_ROLES).toEqual(ROLES);
  });
});

describe("the permission map", () => {
  it("lists only known roles, with no duplicates, and every permission has at least one role", () => {
    for (const name of PERMISSION_NAMES) {
      const roles = PERMISSIONS[name];
      expect(roles.length, name).toBeGreaterThan(0);
      expect(new Set(roles).size, name).toBe(roles.length);
      for (const r of roles) expect(ROLES, `${name}: ${r}`).toContain(r);
    }
  });
  it("an unknown role or unknown permission is refused, never allowed", () => {
    expect(can("hacker", "receipt.collect")).toBe(false);
    expect(can(undefined, "receipt.collect")).toBe(false);
    expect(can("admin", "no.such.permission")).toBe(false);
    expect(can("owner", "receipt.collect")).toBe(false); // the Owner is not a school role
    expect(rolesWith("no.such.permission")).toEqual([]);
  });
  it("the Principal holds no write permission: every .write/.manage/.decide/etc. is closed to the Principal", () => {
    const writeWords =
      /\.(write|manage|collect|reprint|export|import|cancel|cancel\.request|decide|enter|set|reverse|close|hardreset)$/;
    const readExports = ["feesdb.export"]; // downloading a report is not a change (owner: Principal downloads reports)
    for (const name of PERMISSION_NAMES) {
      if (readExports.includes(name)) continue;
      if (writeWords.test(name))
        expect(can("principal", name), name).toBe(false);
    }
  });
  it("Cashier: collects and reprints, no Cashbook, no accounts, no payroll, no student edit rights beyond today", () => {
    expect(can("cashier", "receipt.collect")).toBe(true);
    // owner 2026-12-28: no approval step; Admin, Cashier and Accountant cancel directly (same day only, checked on the server)
    for (const r of ["admin", "cashier", "accountant"])
      expect(can(r, "receipt.cancel"), r).toBe(true);
    for (const r of ["principal", "teacher"])
      expect(can(r, "receipt.cancel"), r).toBe(false);
    // owner 2027-01-01: only the Admin writes a correction note on a receipt
    expect(can("admin", "receipt.note")).toBe(true);
    for (const r of ["cashier", "accountant", "principal", "teacher"])
      expect(can(r, "receipt.note"), r).toBe(false);
    expect(PERMISSION_NAMES).not.toContain("receipt.cancel.request");
    expect(PERMISSION_NAMES).not.toContain("cancellation.decide");
    expect(PERMISSION_NAMES).not.toContain("cancellation.view");
    expect(can("cashier", "cashbook.view")).toBe(false);
    expect(can("cashier", "accounts.view")).toBe(false);
    expect(can("cashier", "payroll.read")).toBe(false);
    expect(can("cashier", "employee.read")).toBe(false);
    expect(can("cashier", "audit.view")).toBe(false);
  });
  it("Accountant: reads the accounts side now, cannot collect fees, cannot approve anything, writes only the accounts side", () => {
    for (const p of [
      "accounts.view",
      "cashbook.view",
      "report.view",
      "audit.view",
      "feesdb.view",
      "feestructure.view",
      "receipt.view",
      "student.fee.view",
      "employee.read",
      "transport.view",
      "expense.write",
      "petty.write",
      "transfer.write",
      "receipt.export",
      "payroll.read",
      "payroll.write",
    ])
      expect(can("accountant", p), p).toBe(true);
    for (const p of [
      "receipt.collect",
      "payroll.reopen",
      "student.read",
      "student.write",
      "user.manage",
      "rebate.manage",
      "feestructure.manage",
      "expense.amount.edit", // owner 2026-12-24: Admin only
      "money.opening.set",
      "bank.manage",
      "expensehead.manage",
    ])
      expect(can("accountant", p), p).toBe(false);
  });
  it("Teacher holds only the school name and the two own-class permissions", () => {
    const held = PERMISSION_NAMES.filter((n) => can("teacher", n));
    expect(held).toEqual([
      "school.view",
      "teacher.view",
      "teacher.student.edit",
    ]);
  });
  it("Admin-only controls stay Admin-only", () => {
    for (const p of [
      "user.manage",
      "backup.manage",
      "payroll.reopen",
      "system.hardreset",
      "session.close",
      "feestructure.manage",
      "employee.write",
    ])
      expect(rolesWith(p), p).toEqual(["admin"]);
  });
});

describe("the menu follows the map", () => {
  it("the Cashier has no Cashbook, the Accountant has it", () => {
    expect(navForRole("cashier").map((i) => i.key)).not.toContain("cashbook");
    expect(navForRole("accountant").map((i) => i.key)).toContain("cashbook");
  });
  it("a menu item is never offered to a role that the server would refuse", () => {
    for (const item of NAV_ITEMS.filter((i) => i.permission))
      for (const r of item.roles) expect(can(r, item.permission)).toBe(true);
  });
  it("Teacher sees only Dashboard and My Class; Accountant has no collect-fee or approvals", () => {
    expect(navForRole("teacher").map((i) => i.key)).toEqual([
      "dashboard",
      "my-class",
    ]);
    const ac = navForRole("accountant").map((i) => i.key);
    expect(ac).not.toContain("collect-fee");
    expect(ac).not.toContain("approvals");
    expect(ac).not.toContain("users-settings");
  });
});

describe("access switches", () => {
  it("only Cashier and Accountant pairs are switchable, never money-critical or Admin/Principal", async () => {
    const { ACCESS_RULES, PERMISSIONS } = await import("./permissions.js");
    for (const r of ACCESS_RULES) {
      expect(["cashier", "accountant"]).toContain(r.role);
      expect(PERMISSIONS[r.permission]).toBeDefined();
      expect(PERMISSIONS[r.permission]).not.toContain(r.role);
    }
    const perms = ACCESS_RULES.map((r) => r.permission);
    for (const p of perms)
      expect(p).not.toMatch(
        /cancel|cashbook|payroll|money|expense|student\.delete/,
      );
  });
  it("canWith adds a right only for the named role and only when the key is on", async () => {
    const { canWith } = await import("./permissions.js");
    expect(canWith("cashier", "student.write", [])).toBe(false);
    expect(canWith("cashier", "student.write", ["cashier.student.write"])).toBe(
      true,
    );
    expect(
      canWith("accountant", "student.write", ["cashier.student.write"]),
    ).toBe(false);
    expect(
      canWith("principal", "student.write", ["cashier.student.write"]),
    ).toBe(false);
    expect(
      canWith("cashier", "student.delete", ["cashier.student.write"]),
    ).toBe(false);
    expect(
      canWith("accountant", "employee.write", ["accountant.employee.write"]),
    ).toBe(true);
    expect(
      canWith("accountant", "transport.manage", [
        "accountant.transport.manage",
      ]),
    ).toBe(true);
    expect(canWith("admin", "student.write", [])).toBe(true);
    expect(canWith("owner", "student.write", ["cashier.student.write"])).toBe(
      false,
    );
  });
});
