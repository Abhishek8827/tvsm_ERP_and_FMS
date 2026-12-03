import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useDebouncedValue } from "./useDebouncedValue";

describe("useDebouncedValue", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("keeps the old value until typing stops, then updates once", () => {
    const { result, rerender } = renderHook(
      ({ v }) => useDebouncedValue(v, 400),
      {
        initialProps: { v: "" },
      },
    );
    for (const v of ["r", "ra", "raj"]) {
      rerender({ v });
      act(() => vi.advanceTimersByTime(200));
    }
    expect(result.current).toBe("");
    act(() => vi.advanceTimersByTime(400));
    expect(result.current).toBe("raj");
  });

  it("clears the timer on unmount", () => {
    const { unmount } = renderHook(() => useDebouncedValue("x", 400));
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
