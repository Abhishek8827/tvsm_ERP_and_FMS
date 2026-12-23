import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../api/client";
import {
  Card,
  EmptyState,
  ErrorState,
  PageHeader,
  Spinner,
  useToast,
} from "../components/ui";
import { errorText } from "../lib/rupees";

/** Admin: switch a few extra rights on or off for the Cashier and the Accountant of this school. */
export function AccessControl() {
  const { notify } = useToast();
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ["access-rules"],
    queryFn: () => api("/api/access-rules"),
  });
  const toggle = useMutation({
    mutationFn: ({ key, enabled }) =>
      api(`/api/access-rules/${key}`, { method: "PUT", body: { enabled } }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["access-rules"] });
      notify("Saved. It applies the next time that person opens a page.", "success"); // prettier-ignore
    },
    onError: (e) => notify(errorText(e), "error"),
  });

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Access control" />
      <Card
        title="Extra rights"
        subtitle="Switch a right on to give it to that role, off to take it away. The Admin always has full access. The Principal can only view."
      >
        {query.isPending && <Spinner label="Loading access rules" />}
        {query.isError && (
          <ErrorState
            message={query.error.message}
            onRetry={() => void query.refetch()}
          />
        )}
        {
          query.data && query.data.rules.length === 0 &&
          <EmptyState title="Nothing can be switched" description="No access rules are available." /> // prettier-ignore
        }
        {query.data && query.data.rules.length > 0 && (
          <ul className="divide-y divide-line">
            {query.data.rules.map((r) => (
              <li
                key={r.key}
                className="flex items-center justify-between gap-3 py-3"
              >
                {" "}
                {/* prettier-ignore */}
                <label htmlFor={r.key} className="text-sm text-ink">
                  {r.label}
                </label>
                <input
                  id={r.key}
                  type="checkbox"
                  role="switch"
                  className="h-5 w-5"
                  checked={r.enabled}
                  disabled={toggle.isPending}
                  onChange={(e) =>
                    toggle.mutate({ key: r.key, enabled: e.target.checked })
                  }
                />
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
