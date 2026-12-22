import { describe, expect, it } from "vitest";
import { ROLES } from "./roles.js";
import { passwordMin, passwordProblem } from "./passwords.js";

describe("password length by role", () => {
  it("Owner 12, Admin 8, Principal 8, Cashier 8, Accountant 8, Teacher 8", () => {
    expect([
      passwordMin("owner"),
      passwordMin("admin"),
      passwordMin("principal"),
      passwordMin("cashier"),
      passwordMin("accountant"),
      passwordMin("teacher"),
    ]).toEqual([12, 8, 8, 8, 8, 8]);
  });
  it("accepts exactly the minimum and refuses one less", () => {
    expect(passwordProblem("cashier", "abcdefgh")).toBeUndefined();
    expect(passwordProblem("cashier", "abcdefg")).toMatch(/8/);
    expect(passwordProblem("admin", "abcdefgh")).toBeUndefined();
    expect(passwordProblem("admin", "abcdefg")).toMatch(/8/);
    expect(passwordProblem("owner", "a".repeat(11))).toMatch(/12/);
  });
  // docs/ROLES.md section 5 (owner, 2026-12-13): an unknown role must fail, never fall back to Admin's length.
  it("an unknown role fails, it never borrows another role's length", () => {
    expect(() => passwordMin("whatever")).toThrow(/whatever/);
    expect(passwordProblem("whatever", "a".repeat(50))).toBe("Unknown role");
    expect(passwordProblem(undefined, "a".repeat(50))).toBe("Unknown role");
  });
  it("every school role has an explicit minimum", () => {
    for (const r of ROLES) expect(passwordMin(r)).toBeGreaterThanOrEqual(8);
  });
});
