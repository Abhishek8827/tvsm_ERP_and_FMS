import { describe, expect, it } from "vitest";
import { INACTIVE_REASONS, inactiveLabel } from "./studentStatus";

describe("inactiveLabel", () => {
  it("names every reason a student can leave for", () => {
    expect(inactiveLabel("left_with_tc")).toBe("Left with TC");
    expect(inactiveLabel("left_without_tc")).toBe("Left without TC");
    expect(inactiveLabel("passed_out")).toBe("Passed out");
  });
  it('never mislabels an unknown or missing reason as "Left without TC"', () => {
    expect(inactiveLabel(null)).toBe("Inactive");
    expect(inactiveLabel("something")).toBe("Inactive");
  });
  it("the form offers exactly these reasons", () => {
    expect(INACTIVE_REASONS.map((r) => r.value)).toEqual([
      "left_with_tc",
      "left_without_tc",
      "passed_out",
    ]);
  });
});
