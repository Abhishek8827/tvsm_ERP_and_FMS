import { describe, expect, it } from "vitest";
import { onlySent, splitClears } from "./patch.js";

describe("patch helpers", () => {
  it("keeps only the fields that were really sent", () => {
    expect(onlySent({ name: "A", isRTE: false }, { name: "A" })).toEqual({
      name: "A",
    });
  });
  it("null on a clearable field becomes an erase, other values are set", () => {
    const { set, unset } = splitClears(
      { phone: null, name: "A", leftAt: null },
      ["phone"],
    );
    expect(unset).toEqual({ phone: "" });
    expect(set).toEqual({ name: "A", leftAt: null });
  });
});
