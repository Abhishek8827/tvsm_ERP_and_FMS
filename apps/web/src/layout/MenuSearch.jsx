import { Search } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';

/**
 * A small search box in the top bar. It finds MENUS only (pages the person can open), nothing else.
 * Type, use the arrow keys, press Enter, or click a result to go there.
 */
export function MenuSearch({ layout }) {
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  // Below the desktop width the box is a search button that opens a full-width box over the top bar.
  const [wide, setWide] = useState(false);
  const input = useRef(null);
  useEffect(() => {
    if (wide) input.current?.focus();
  }, [wide]);
  const box = useRef(null);
  const all = useMemo(
    () =>
      layout.flatMap((e) =>
        e.type === 'link'
          ? [{ ...e.item, group: null }]
          : e.items.map((i) => ({ ...i, group: e.label })),
      ),
    [layout],
  );
  const term = q.trim().toLowerCase();
  const results = term
    ? all
        .filter((i) =>
          `${i.label} ${i.group ?? ''}`.toLowerCase().includes(term),
        )
        .slice(0, 8)
    : [];
  const go = (item) => {
    setQ('');
    setOpen(false);
    setWide(false);
    navigate(item.path);
  };
  const onKey = (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => Math.min(a + 1, results.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === 'Enter' && results[active]) {
      e.preventDefault();
      go(results[active]);
    } else if (e.key === 'Escape') {
      setOpen(false);
      setWide(false);
      setQ('');
    }
  };
  const show = open && term.length > 0;
  return (
    <>
      <button
        type="button"
        aria-label="Open search"
        onClick={() => setWide(true)}
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-ink transition-colors hover:bg-slate-100 lg:hidden"
      >
        <Search size={20} aria-hidden="true" />
      </button>
      <div
        ref={box}
        className={
          wide
            ? 'fixed inset-x-3 top-4 z-50 block rounded-xl bg-white shadow-lift'
            : 'relative hidden w-56 min-w-0 max-w-full lg:block xl:w-64'
        }
        onBlur={(e) => {
          if (!box.current?.contains(e.relatedTarget)) {
            setOpen(false);
            setWide(false);
          }
        }}
      >
        <Search
          size={16}
          aria-hidden="true"
          className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted"
        />
        <input
          ref={input}
          type="search"
          role="combobox"
          aria-label="Search menus"
          aria-expanded={show}
          aria-controls="menu-search-results"
          placeholder="Search menus…"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setActive(0);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKey}
          className="h-10 w-full rounded-xl border border-line bg-slate-50 pl-9 pr-3 text-sm text-ink placeholder:text-ink-muted focus:border-brand focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/20"
        />
        {show && (
          <ul
            id="menu-search-results"
            role="listbox"
            className="absolute left-0 top-12 z-40 w-72 rounded-xl border border-line bg-white p-1 shadow-lift"
          >
            {results.length === 0 && (
              <li className="px-3 py-2 text-sm text-ink-muted">
                No menu found.
              </li>
            )}
            {results.map((i, idx) => (
              <li key={i.key} role="option" aria-selected={idx === active}>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => go(i)}
                  className={`flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm transition ${
                    idx === active
                      ? 'bg-blue-100 text-brand-dark'
                      : 'text-ink hover:bg-blue-100'
                  }`}
                >
                  <span>
                    {i.label}
                    {i.soon && (
                      <span className="text-xs text-ink-muted"> (Soon)</span>
                    )}
                  </span>
                  {i.group && (
                    <span className="text-xs text-ink-muted">{i.group}</span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
