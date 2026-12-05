import { describe, expect, it } from "vitest";
import { ownerEmailProblem, sharedAccountProblem } from "./ownerGuard.js";

describe("Owner email guard", () => {
  it("refuses an email that is already a school login (by school user row or by claims)", () => {
    expect(
      ownerEmailProblem({
        claims: { role: "admin", tenantId: "tvsm" },
        schoolUser: null,
      }),
    ).toMatch(/different email/);
    expect(ownerEmailProblem({ claims: {}, schoolUser: { _id: 1 } })).toMatch(
      /different email/,
    );
  });
  it("allows a new email and the Owner re-running the seed", () => {
    expect(
      ownerEmailProblem({ claims: undefined, schoolUser: null }),
    ).toBeNull();
    expect(
      ownerEmailProblem({ claims: { role: "owner" }, schoolUser: null }),
    ).toBeNull();
  });
});

describe("shared sign-in account guard", () => {
  it("blocks an account that is also the Owner, or belongs to another school", () => {
    expect(
      sharedAccountProblem({ claims: { role: "owner" }, tenantId: "t1" }),
    ).toMatch(/Owner/);
    expect(
      sharedAccountProblem({
        claims: { role: "admin", tenantId: "t1" },
        ownerUser: { _id: 1 },
        tenantId: "t1",
      }),
    ).toMatch(/Owner/);
    expect(
      sharedAccountProblem({
        claims: { role: "admin", tenantId: "t2" },
        tenantId: "t1",
      }),
    ).toMatch(/another school/);
  });
  it("lets a school's own account through", () => {
    expect(
      sharedAccountProblem({
        claims: { role: "cashier", tenantId: "t1" },
        tenantId: "t1",
      }),
    ).toBeNull();
  });
});
