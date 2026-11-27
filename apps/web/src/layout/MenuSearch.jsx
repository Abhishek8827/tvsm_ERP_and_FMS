import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { classLabel, formatINR } from '@erp/shared';
import { api } from '../api/client';
import { useDebouncedValue } from '../lib/useDebouncedValue';

/**
 * The search box in the top bar. One box finds students (name, father, scholar no., mobile),
 * receipts (number, or the student) and the menus the person can open. Type, use the arrow
 * keys, press Enter, or click a result to go there. A student row also has a Collect shortcut
 * (for people who can collect fees).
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
  const canCollect = all.some((i) => i.path === '/collect-fee');
  const menus = term
    ? all
        .filter((i) =>
          `${i.label} ${i.group ?? ''}`.toLowerCase().includes(term),
        )
        .slice(0, 4)
        .map((i) => ({
          key: `m-${i.key}`,
          kind: 'Menu',
          title: i.label + (i.soon ? ' (Soon)' : ''),
          hint: i.group ?? '',
          path: i.path,
        }))
    : [];
  // Records: asked from the server after a short pause, only from 2 letters.
  const recordTerm = useDebouncedValue(term, 300);
  const found = useQuery({
    queryKey: ['global-search', recordTerm],
    queryFn: () => api(`/api/search?q=${encodeURIComponent(recordTerm)}`),
    enabled: recordTerm.length >= 2 && term.length >= 2,
    placeholderData: keepPreviousData,
    staleTime: 10_000,
    retry: false,
  });
  const records = term.length >= 2 ? found.data : null;
  const students = (records?.students ?? []).map((s) => ({
    key: `s-${s.id}`,
    kind: 'Student',
    title: s.name,
    hint: `Scholar ${s.admissionNo} · ${classLabel(s.classKey)}${s.section ? ` ${s.section}` : ''}`,
    path: `/students/${s.id}`,
    collectPath: canCollect ? `/collect-fee?student=${s.id}` : null,
  }));
  const receipts = (records?.receipts ?? []).map((r) => ({
    key: `r-${r.id}`,
    kind: 'Receipt',
    title: r.number,
    hint: `${r.studentName} · ${formatINR(r.totalPaise)}${r.status === 'cancelled' ? ' · cancelled' : ''}`,
    path: `/receipts/${r.id}`,
  }));
  const results = [...students, ...receipts, ...menus];
  const go = (item, path = item.path) => {
    setQ('');
    setOpen(false);
    setWide(false);
    navigate(path);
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
      // Ctrl/Cmd+Enter on a student goes straight to collecting their fee.
      const r = results[active];
      go(r, (e.ctrlKey || e.metaKey) && r.collectPath ? r.collectPath : r.path);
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
          aria-label="Search"
          aria-expanded={show}
          aria-controls="global-search-results"
          placeholder="Search students, receipts, menus…"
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
            id="global-search-results"
            role="listbox"
            className="absolute left-0 top-12 z-40 max-h-[70dvh] w-80 max-w-[calc(100vw-1.5rem)] overflow-y-auto rounded-xl border border-line bg-white p-1 shadow-lift"
          >
            {results.length === 0 && (
              <li className="px-3 py-2 text-sm text-ink-muted">
                {found.isFetching ? 'Searching…' : 'Nothing found.'}
              </li>
            )}
            {results.map((i, idx) => (
              <li key={i.key} role="option" aria-selected={idx === active}>
                <div
                  className={`flex items-center gap-1 rounded-lg transition ${
                    idx === active ? 'bg-blue-100' : 'hover:bg-blue-100'
                  }`}
                >
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => go(i)}
                    className="flex min-h-11 min-w-0 flex-1 flex-col px-3 py-1.5 text-left text-sm text-ink"
                  >
                    <span className="flex items-center gap-2">
                      <span className="truncate font-medium">{i.title}</span>
                      <span className="shrink-0 text-[10px] uppercase tracking-wide text-ink-muted">
                        {i.kind}
                      </span>
                    </span>
                    {i.hint && (
                      <span className="truncate text-xs text-ink-muted">
                        {i.hint}
                      </span>
                    )}
                  </button>
                  {i.collectPath && (
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => go(i, i.collectPath)}
                      className="mr-1 shrink-0 rounded-lg bg-brand px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-brand-dark"
                    >
                      Collect
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
