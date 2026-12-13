import { describe, expect, it } from "vitest";
import { passwordMin, passwordProblem } from "./passwords.js";

describe("password length by role", () => {
  it("Owner 12, Admin 8, Principal 8, Cashier 8", () => {
    expect([
      passwordMin("owner"),
      passwordMin("admin"),
      passwordMin("principal"),
      passwordMin("cashier"),
    ]).toEqual([12, 8, 8, 8]);
  });
  it("accepts exactly the minimum and refuses one less", () => {
    expect(passwordProblem("cashier", "abcdefgh")).toBeUndefined();
    expect(passwordProblem("cashier", "abcdefg")).toMatch(/8/);
    expect(passwordProblem("admin", "abcdefgh")).toBeUndefined();
    expect(passwordProblem("admin", "abcdefg")).toMatch(/8/);
    expect(passwordProblem("owner", "a".repeat(11))).toMatch(/12/);
  });
  it("an unknown role gets the Admin length, never less", () => {
    expect(passwordMin("whatever")).toBe(8);
  });
});
