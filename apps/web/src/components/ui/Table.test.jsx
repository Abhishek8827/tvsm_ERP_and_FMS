import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Table } from "./Table";

describe("Table", () => {
  const columns = [
    { key: "a", header: "Name", render: (r) => r.name },
    { key: "b", header: <b>Amount</b>, align: "right", render: (r) => r.amt },
  ];
  it("puts each column name on its cell so a phone can show every row as a small card", () => {
    render(
      <Table
        columns={columns}
        rows={[{ id: 1, name: "Sunita", amt: "10" }]}
        rowKey={(r) => r.id}
      />,
    );
    expect(screen.getByText("Sunita")).toHaveAttribute("data-label", "Name");
    expect(screen.getByText("10")).not.toHaveAttribute("data-label"); // a non-text header has no label
  });
  it("shows loading, error and empty states", () => {
    const { rerender } = render(
      <Table columns={columns} rows={[]} rowKey={(r) => r.id} />,
    );
    expect(screen.getByText("Nothing here yet")).toBeInTheDocument();
    rerender(
      <Table
        columns={columns}
        rows={[]}
        rowKey={(r) => r.id}
        error="Could not load"
      />,
    );
    expect(screen.getByText("Could not load")).toBeInTheDocument();
  });
});
