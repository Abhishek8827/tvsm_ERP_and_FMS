import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CrashScreen } from "./CrashScreen";

function Boom() {
  throw new Error("boom");
}

describe("CrashScreen", () => {
  it("shows a reload button instead of a blank page", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    render(
      <CrashScreen>
        <Boom />
      </CrashScreen>,
    );
    expect(screen.getByRole("button", { name: "Reload" })).toBeInTheDocument();
  });
  it("shows the app when nothing is wrong", () => {
    render(
      <CrashScreen>
        <p>fine</p>
      </CrashScreen>,
    );
    expect(screen.getByText("fine")).toBeInTheDocument();
  });
});
