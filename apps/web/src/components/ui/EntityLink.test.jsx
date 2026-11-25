import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { EntityLink, links } from "./EntityLink";

describe("EntityLink", () => {
  it("is a link to the record", () => {
    render(
      <MemoryRouter>
        <EntityLink to={links.receipt("r1")}>FR-1</EntityLink>
      </MemoryRouter>,
    );
    expect(screen.getByRole("link", { name: "FR-1" })).toHaveAttribute(
      "href",
      "/receipts/r1",
    );
  });
  it("is plain text when there is no target", () => {
    render(
      <MemoryRouter>
        <EntityLink to={links.student(null)}>Asha</EntityLink>
      </MemoryRouter>,
    );
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getByText("Asha")).toBeInTheDocument();
  });
  it("builds the right addresses", () => {
    expect(links.student("s1")).toBe("/students/s1");
    expect(links.voucher("v1")).toBe("/expense-vouchers/v1");
  });
});
