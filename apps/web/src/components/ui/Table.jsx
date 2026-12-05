import { EmptyState, ErrorState, Spinner } from "./states";
export function Table({
  columns,
  rows,
  rowKey,
  loading,
  error,
  onRetry,
  emptyTitle = "Nothing here yet",
  emptyDescription,
}) {
  if (loading) return <Spinner />;
  if (error) return <ErrorState message={error} onRetry={onRetry} />;
  if (!rows || rows.length === 0)
    return <EmptyState title={emptyTitle} description={emptyDescription} />;
  return (
    <div className="glass overflow-x-auto rounded-lg shadow-card">
      {/* On a phone (below md) each row becomes a small card: the column name on the left, the value on the right. Same markup, only the styling changes. */}
      <table className="w-full text-left text-sm max-md:block">
        <thead className="bg-slate-50 text-xs uppercase tracking-wide text-ink-muted max-md:sr-only">
          <tr>
            {columns.map((c) => (
              <th
                key={c.key}
                scope="col"
                className={`px-4 py-3 font-medium ${c.align === "right" ? "text-right" : ""}`}
              >
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line max-md:block">
          {rows.map((row) => (
            <tr
              key={rowKey(row)}
              className="transition-colors hover:bg-slate-50 max-md:block max-md:px-4 max-md:py-3"
            >
              {columns.map((c) => (
                <td
                  key={c.key}
                  data-label={
                    typeof c.header === "string" ? c.header : undefined
                  }
                  className={`px-4 py-3 ${c.align === "right" ? "text-right tabular-nums" : ""} ${c.className ?? ""} max-md:flex max-md:items-start max-md:justify-between max-md:gap-4 max-md:px-0 max-md:py-1.5 max-md:text-right max-md:before:shrink-0 max-md:before:text-left max-md:before:text-xs max-md:before:font-medium max-md:before:uppercase max-md:before:tracking-wide max-md:before:text-ink-muted max-md:before:content-[attr(data-label)]`}
                >
                  {c.render(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
