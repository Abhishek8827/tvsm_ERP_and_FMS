import { describe, expect, it } from "vitest";
import {
  grossForMonth,
  isAadhaar,
  isPan,
  maskAadhaar,
  maskPan,
  EMPLOYEE_DOCUMENT_KEYS,
} from "./index.js";

describe("Aadhaar and PAN", () => {
  it("Aadhaar is exactly 12 digits", () => {
    expect(isAadhaar("123456789012")).toBe(true);
    for (const bad of [
      "12345678901",
      "1234567890123",
      "12345678901a",
      "",
      null,
      " 123456789012",
    ])
      expect(isAadhaar(bad), String(bad)).toBe(false);
  });
  it("PAN is 5 capital letters, 4 digits, 1 capital letter", () => {
    expect(isPan("ABCDE1234F")).toBe(true);
    for (const bad of [
      "abcde1234f",
      "ABCDE12345",
      "ABCD1234FF",
      "ABCDE1234",
      "ABCDE1234FG",
      "",
      null,
    ])
      expect(isPan(bad), String(bad)).toBe(false);
  });
  it("masking shows only the last 4", () => {
    expect(maskAadhaar("123456789012")).toBe("XXXXXXXX9012");
    expect(maskPan("ABCDE1234F")).toBe("XXXXXX234F");
    expect(maskAadhaar(null)).toBeNull();
    expect(maskPan(undefined)).toBeNull();
  });
});

describe("grossForMonth", () => {
  const rows = [
    { fromMonth: "2025-04", grossPaise: 2000000 },
    { fromMonth: "2026-07", grossPaise: 2200000 },
    { fromMonth: "2026-01", grossPaise: 2100000 }, // rows may come in any order
  ];
  it("uses the latest row that has started", () => {
    expect(grossForMonth(rows, "2025-04")).toBe(2000000);
    expect(grossForMonth(rows, "2025-12")).toBe(2000000);
    expect(grossForMonth(rows, "2026-01")).toBe(2100000);
    expect(grossForMonth(rows, "2026-06")).toBe(2100000);
    expect(grossForMonth(rows, "2026-07")).toBe(2200000);
    expect(grossForMonth(rows, "2030-01")).toBe(2200000);
  });
  it("a month before the first row has no salary (null, not a guess)", () => {
    expect(grossForMonth(rows, "2025-03")).toBeNull();
    expect(grossForMonth([], "2026-01")).toBeNull();
    expect(grossForMonth(undefined, "2026-01")).toBeNull();
  });
});

describe("document checklist", () => {
  it("keys are unique", () => {
    expect(new Set(EMPLOYEE_DOCUMENT_KEYS).size).toBe(
      EMPLOYEE_DOCUMENT_KEYS.length,
    );
  });
});
