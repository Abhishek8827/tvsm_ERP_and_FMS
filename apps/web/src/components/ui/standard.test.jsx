import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { Badge } from "./Badge";
import { StatCard } from "./Card";
import { Dialog } from "./Dialog";
import { Input } from "./Field";
import { FilterBar } from "./FilterBar";
import { PageHeader } from "./PageHeader";

describe("FilterBar on a phone", () => {
  it("keeps two or fewer controls as they are, with no fold button", () => {
    render(
      <FilterBar>
        <Input label="Search" />
        <Input label="Class" />
      </FilterBar>,
    );
    expect(screen.queryByRole("button", { name: /filters/i })).toBeNull();
  });

  it("folds the controls after the first behind a button that says what it does", async () => {
    render(
      <FilterBar>
        <Input label="Search" />
        <Input label="Class" />
        <Input label="Status" />
      </FilterBar>,
    );
    const toggle = screen.getByRole("button", { name: "Show filters" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(toggle);
    expect(
      screen.getByRole("button", { name: "Hide filters" }),
    ).toHaveAttribute("aria-expanded", "true");
  });
});

describe("shared pieces", () => {
  it("a field links its hint and its error to the input", () => {
    const { rerender } = render(<Input label="Amount" hint="In rupees" />);
    expect(screen.getByLabelText("Amount")).toHaveAccessibleDescription(
      "In rupees",
    );
    rerender(<Input label="Amount" error="Enter an amount" />);
    expect(screen.getByLabelText("Amount")).toHaveAccessibleDescription(
      "Enter an amount",
    );
  });

  it("a stat tile shows its status dot only when it has a tone", () => {
    const { container, rerender } = render(
      <StatCard label="Dues" value="12" />,
    );
    expect(container.querySelector("span.rounded-full")).toBeNull();
    rerender(<StatCard label="Dues" value="12" tone="warning" />);
    expect(container.querySelector("span.rounded-full")).not.toBeNull();
    expect(screen.getByText("Dues")).toBeInTheDocument(); // the label still says what it is
  });

  it("a badge keeps its words and has the special pair", () => {
    render(<Badge tone="special">Holiday</Badge>);
    expect(screen.getByText("Holiday").className).toMatch(/bg-brand/);
  });

  it("a dialog can fill the screen on a phone, and is a normal card otherwise", () => {
    const { rerender } = render(
      <Dialog open title="Student" onClose={() => {}}>
        x
      </Dialog>,
    );
    expect(screen.getByRole("dialog").className).not.toMatch(/max-sm:h-dvh/);
    rerender(
      <Dialog open title="Student" onClose={() => {}} fullOnPhone>
        x
      </Dialog>,
    );
    expect(screen.getByRole("dialog").className).toMatch(/max-sm:h-dvh/);
  });

  it("the page header can show today's date as a pill", () => {
    const { container } = render(<PageHeader title="Dashboard" showDate />);
    expect(container.querySelector("time")).not.toBeNull();
  });
});
