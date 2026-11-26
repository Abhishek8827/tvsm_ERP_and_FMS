/**
 * Layout wrapper for search + filters. Individual filters are Input/Select components.
 * oneRow keeps every filter on a single line (each shrinks to share the width; scrolls sideways on a very narrow screen).
 */
export function FilterBar({ children, oneRow = false }) {
  return (
    <div
      role="search"
      className={
        oneRow
          ? 'glass flex flex-nowrap items-end gap-3 overflow-x-auto max-sm:flex-wrap rounded-card p-4 shadow-card [&>*]:min-w-[9rem] [&>*]:flex-1'
          : 'grid gap-3 glass rounded-card p-4 shadow-card sm:grid-cols-2 lg:grid-cols-4'
      }
    >
      {children}
    </div>
  );
}
