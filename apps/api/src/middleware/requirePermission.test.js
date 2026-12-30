import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PERMISSION_NAMES, ROLES } from "@erp/shared";
import { requirePermission } from "./requirePermission.js";

const run = (permission, user) => {
  let result;
  requirePermission(permission)({ user }, {}, (e) => (result = e ?? "next"));
  return result;
};

describe("requirePermission", () => {
  it("refuses a permission name that is not in the map (typo fails at start)", () => {
    expect(() => requirePermission("student.wirte")).toThrow(
      /Unknown permission/,
    );
  });
  it("401 without a user", () => {
    expect(
      run("school.view", undefined).statusCode ??
        run("school.view", undefined).status,
    ).toBe(401);
  });
  it("refuses an unknown role and the owner on every permission", () => {
    for (const p of PERMISSION_NAMES)
      for (const role of ["owner", "superuser", "", undefined]) {
        const e = run(p, { role });
        expect(e).not.toBe("next");
        expect(e.code).toBe("FORBIDDEN");
      }
  });
  it("the Principal is refused on every write permission", () => {
    const writes = PERMISSION_NAMES.filter((p) =>
      /\.(write|manage|collect|import|decide|cancel|set|reverse|enter|settings|close|reprint|request|edit)(\.|$)/.test(
        p,
      ),
    );
    expect(writes.length).toBeGreaterThan(10);
    for (const p of writes)
      expect(run(p, { role: "principal" })).not.toBe("next");
  });
  it("the Teacher is allowed only school.view and the two own-class permissions", () => {
    for (const p of PERMISSION_NAMES)
      expect(run(p, { role: "teacher" }) === "next").toBe(
        ["school.view", "teacher.view", "teacher.student.edit"].includes(p),
      );
  });
  it("every known role gets a clean allow or 403 for every permission", () => {
    for (const role of ROLES)
      for (const p of PERMISSION_NAMES) {
        const r = run(p, { role });
        expect(r === "next" || r.code === "FORBIDDEN").toBe(true);
      }
  });
});

describe("route files", () => {
  // The platform Owner has no school permissions, so the Owner routes check the role itself.
  it("only the Owner route files (owner.js, ownerHardReset.js) still use requireRole", () => {
    const dir = join(import.meta.dirname, "../routes");
    const bad = readdirSync(dir)
      .filter(
        (f) =>
          f.endsWith(".js") &&
          !f.endsWith(".test.js") &&
          !["owner.js", "ownerHardReset.js"].includes(f),
      )
      .filter((f) => /requireRole/.test(readFileSync(join(dir, f), "utf8")));
    expect(bad).toEqual([]);
  });
});
