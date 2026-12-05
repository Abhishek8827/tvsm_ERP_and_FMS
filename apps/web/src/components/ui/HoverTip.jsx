import { useState } from "react";
import { createPortal } from "react-dom";

/**
 * Shows a small name label next to whatever it wraps while the pointer (or keyboard focus) is on
 * it. The label is drawn on the page itself (a portal), so a scrolling sidebar cannot clip it.
 * `side` = where the label goes: 'right' (sidebar), 'left' or 'bottom' (round shortcut buttons).
 */
export function HoverTip({
  label,
  side = "right",
  disabled = false,
  className = "",
  children,
}) {
  const [pos, setPos] = useState(null);
  const show = (e) => {
    if (disabled) return;
    const r = e.currentTarget.getBoundingClientRect();
    setPos(
      side === "right"
        ? {
            left: r.right + 10,
            top: r.top + r.height / 2,
            transform: "translateY(-50%)",
          }
        : side === "left"
          ? {
              left: r.left - 10,
              top: r.top + r.height / 2,
              transform: "translate(-100%, -50%)",
            }
          : {
              left: r.left + r.width / 2,
              top: r.bottom + 8,
              transform: "translateX(-50%)",
            },
    );
  };
  const hide = () => setPos(null);
  return (
    <span
      className={`block ${className}`}
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocus={show}
      onBlur={hide}
    >
      {children}
      {pos &&
        createPortal(
          <span
            role="tooltip"
            style={pos}
            className="pointer-events-none fixed z-[60] whitespace-nowrap rounded-lg bg-slate-900 px-2.5 py-1 text-xs font-medium text-white shadow-lift"
          >
            {label}
          </span>,
          document.body,
        )}
    </span>
  );
}
