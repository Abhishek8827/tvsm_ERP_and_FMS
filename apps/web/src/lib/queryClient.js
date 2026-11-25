import { MutationCache, QueryClient } from "@tanstack/react-query";

/**
 * One app-wide query client.
 *
 * SYNC RULE: every screen shows data that other screens also show (a receipt moves the student ledger, the
 * cashbook, bank balances, reports and the dashboard). So after ANY successful change we mark every cached
 * query stale: the screens open right now refetch at once, and the others refetch the next time they open.
 * No page has to remember a list of keys, so a new screen can never be forgotten.
 *
 * A mutation that only reads (for example "preview a file before saving") passes `meta: { sync: false }`.
 */
export function createQueryClient() {
  const client = new QueryClient({
    mutationCache: new MutationCache({
      onSuccess: (_data, _vars, _ctx, mutation) => {
        if (mutation.meta?.sync === false) return;
        void client.invalidateQueries();
      },
    }),
    defaultOptions: {
      // Coming back to the tab refetches anything older than 15 s, so another person's change shows up.
      queries: { staleTime: 15_000, refetchOnWindowFocus: true, retry: false },
    },
  });
  return client;
}
