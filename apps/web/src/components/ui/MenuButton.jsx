import { MoreVertical } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

/**
 * A three-dot button that opens a small menu of actions. The menu is drawn on the page itself
 * (portal), so a scrolling table cannot clip it. items: [{ label, onClick }].
 */
export function MenuButton({ label, items, disabled = false }) {
  const [pos, setPos] = useState(null);
  const button = useRef(null);
  const close = () => setPos(null);
  useEffect(() => {
    if (!pos) return undefined;
    const onKey = (e) => e.key === "Escape" && close();
    const onDown = (e) => {
      if (
        !e.target.closest?.("[data-menu-button]") &&
        !button.current?.contains(e.target)
      )
        close();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onDown);
    window.addEventListener("scroll", close, true);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("scroll", close, true);
    };
  }, [pos]);
  const open = () => {
    const r = button.current.getBoundingClientRect();
    setPos({ right: window.innerWidth - r.right, top: r.bottom + 6 });
  };
  return (
    <>
      <button
        ref={button}
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={!!pos}
        disabled={disabled}
        onClick={() => (pos ? close() : open())}
        className="inline-flex h-10 w-10 items-center justify-center rounded-md border border-line bg-surface text-ink transition hover:bg-brand-soft hover:text-brand-dark disabled:opacity-50"
      >
        <MoreVertical size={18} />
      </button>
      {pos &&
        createPortal(
          <div
            role="menu"
            data-menu-button
            style={{ right: pos.right, top: pos.top }}
            className="fixed z-[60] min-w-40 rounded-md border border-line bg-surface p-1 shadow-lift"
          >
            {items.map((it) => (
              <button
                key={it.label}
                type="button"
                role="menuitem"
                onClick={() => {
                  close();
                  it.onClick();
                }}
                className="flex w-full items-center rounded-lg px-3 py-2 text-left text-sm text-ink transition hover:bg-brand-soft hover:text-brand-dark"
              >
                {it.label}
              </button>
            ))}
          </div>,
          document.body,
        )}
    </>
  );
}
