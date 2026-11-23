import {
  useMutation,
  useQuery,
  QueryClientProvider,
} from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { createQueryClient } from "./queryClient";

function Screen({ read, write, meta }) {
  const q = useQuery({ queryKey: ["ledger", 1], queryFn: read });
  const m = useMutation({ mutationFn: write, meta });
  return (
    <div>
      <p data-testid="v">{q.data ?? "…"}</p>
      <button onClick={() => m.mutate()}>save</button>
    </div>
  );
}

const setup = (write, meta) => {
  let n = 0;
  const read = vi.fn(async () => `v${++n}`);
  const client = createQueryClient();
  render(
    <QueryClientProvider client={client}>
      <Screen read={read} write={write} meta={meta} />
    </QueryClientProvider>,
  );
  return { read, client };
};

describe("app-wide sync", () => {
  it("any successful change refetches the data on screen (no page lists keys)", async () => {
    const { read } = setup(async () => "ok");
    expect(await screen.findByText("v1")).toBeInTheDocument();
    fireEvent.click(screen.getByText("save"));
    expect(await screen.findByText("v2")).toBeInTheDocument();
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("a failed change refreshes nothing", async () => {
    const { read } = setup(async () => {
      throw new Error("no");
    });
    await screen.findByText("v1");
    fireEvent.click(screen.getByText("save"));
    await new Promise((r) => setTimeout(r, 50));
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("a read-only mutation (meta.sync=false) refreshes nothing", async () => {
    const { read } = setup(async () => "preview", { sync: false });
    await screen.findByText("v1");
    fireEvent.click(screen.getByText("save"));
    await new Promise((r) => setTimeout(r, 50));
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("refetches when the tab is focused again and keeps the 15 s freshness", () => {
    const d = createQueryClient().getDefaultOptions().queries;
    expect(d.refetchOnWindowFocus).toBe(true);
    expect(d.staleTime).toBe(15_000);
  });

  it("inactive screens are marked stale, so they refetch when opened", async () => {
    const { client } = setup(async () => "ok");
    await screen.findByText("v1");
    client.setQueryData(["cashbook", "2026-01-01"], "old");
    fireEvent.click(screen.getByText("save"));
    await waitFor(() =>
      expect(
        client.getQueryState(["cashbook", "2026-01-01"]).isInvalidated,
      ).toBe(true),
    );
  });
});
