import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { BottomNav } from "./BottomNav";
import { DatePill } from "./DatePill";

const items = [
  { to: "/", label: "Dashboard", icon: <i /> },
  { to: "/fees", label: "Fees", icon: <i /> },
];

describe("BottomNav", () => {
  it("marks the open page with aria-current and shows each name", () => {
    render(
      <MemoryRouter initialEntries={["/fees"]}>
        <BottomNav items={items} />
      </MemoryRouter>,
    );
    expect(screen.getByRole("link", { name: "Fees" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(screen.getByRole("link", { name: "Dashboard" })).not.toHaveAttribute(
      "aria-current",
    );
  });

  it("has a More tab only when it is given a handler, and calls it", async () => {
    const onMore = vi.fn();
    const { rerender } = render(
      <MemoryRouter>
        <BottomNav items={items} />
      </MemoryRouter>,
    );
    expect(screen.queryByRole("button", { name: "More" })).toBeNull();
    rerender(
      <MemoryRouter>
        <BottomNav items={items} onMore={onMore} />
      </MemoryRouter>,
    );
    await userEvent.click(screen.getByRole("button", { name: "More" }));
    expect(onMore).toHaveBeenCalledTimes(1);
  });
});

describe("DatePill", () => {
  it("writes the day with the app's date helper, in India time", () => {
    render(<DatePill date="2026-12-31T20:00:00Z" />); // 01:30 on 1 Jan in IST
    expect(screen.getByText("01 Jan 2027")).toBeInTheDocument();
  });
});
