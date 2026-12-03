import { describe, expect, it } from "vitest";
import { dateText, dateTimeText } from "./dates";

describe("dates", () => {
  it("a calendar day stays that day in India", () => {
    expect(dateText("2026-11-03")).toBe("03 Nov 2026");
    expect(dateText("2026-03-31")).toBe("31 Mar 2026");
  });
  it("a moment is shown as its India day and time", () => {
    expect(dateText("2026-11-03T20:00:00Z")).toBe("04 Nov 2026"); // 01:30 IST next day
    expect(dateTimeText("2026-11-03T09:05:00Z")).toBe("03 Nov 2026, 02:35 pm");
  });
  it("empty or invalid gives the fallback, never Invalid Date", () => {
    expect(dateText("")).toBe("-");
    expect(dateText(null)).toBe("-");
    expect(dateText("nonsense", "Never")).toBe("Never");
    expect(dateTimeText(undefined)).toBe("-");
  });
});
