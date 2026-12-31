import { Children, useState } from "react";
import { SlidersHorizontal } from "lucide-react";

/**
 * Layout wrapper for search + filters. Individual filters are Input/Select components.
 * oneRow keeps every filter on a single line (each shrinks to share the width; scrolls sideways on a very narrow screen).
 * On a phone, when there are more than two controls, the first (the search) stays in view and the
 * rest fold behind a "More filters" button, so a long filter panel does not push the list off
 * the screen. From 640 px up everything is shown as before.
 */
export function FilterBar({ children, oneRow = false }) {
  const kids = Children.toArray(children);
  const fold = kids.length > 2;
  const [open, setOpen] = useState(false);
  return (
    <div
      role="search"
      className={
        oneRow
          ? "glass flex flex-nowrap items-end gap-3 overflow-x-auto max-sm:flex-wrap rounded-compact p-4 shadow-card [&>*]:min-w-[9rem] [&>*]:flex-1"
          : "grid gap-3 glass rounded-compact p-4 shadow-card sm:grid-cols-2 lg:grid-cols-4"
      }
    >
      {fold ? (
        <>
          {kids[0]}
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen((o) => !o)}
            className="inline-flex min-h-10 items-center justify-center gap-2 rounded-full border border-brand/40 px-4 text-secondary font-semibold text-brand-ink hover:bg-brand-soft sm:hidden"
          >
            <SlidersHorizontal size={16} aria-hidden="true" />
            {open ? "Hide filters" : "Show filters"}
          </button>
          <div className={`${open ? "contents" : "hidden"} sm:contents`}>
            {kids.slice(1)}
          </div>
        </>
      ) : (
        kids
      )}
    </div>
  );
}
