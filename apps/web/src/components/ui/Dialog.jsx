import { useEffect, useId, useRef, useState } from "react";
import { Button } from "./Button";
import { Input } from "./Field";
const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Keeps Tab and Shift+Tab on the controls of the dialog. */
function trapTab(e, panel) {
  if (!panel) return;
  const items = [...panel.querySelectorAll(FOCUSABLE)];
  const first = items[0] ?? panel;
  const last = items.at(-1) ?? panel;
  const at = document.activeElement;
  const outside = !panel.contains(at) || at === panel;
  if (e.shiftKey && (outside || at === first)) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && (at === last || !panel.contains(at))) {
    e.preventDefault();
    first.focus();
  }
}

/** Accessible modal: Escape closes, focus moves in and stays in, then returns to the opener. */
export function Dialog({
  open,
  title,
  onClose,
  children,
  footer,
  fullOnPhone = false,
}) {
  const titleId = useId();
  const panelRef = useRef(null);
  // WHY a ref: parents often pass a new onClose function on every render. If the effect depended
  // on it, focus would jump back to the dialog on every keystroke typed inside it.
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });
  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement;
    const onKey = (e) => {
      if (e.key === "Escape") onCloseRef.current();
      else if (e.key === "Tab") trapTab(e, panelRef.current);
    };
    document.addEventListener("keydown", onKey);
    panelRef.current?.focus();
    return () => {
      document.removeEventListener("keydown", onKey);
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, [open]);
  if (!open) return null;
  return (
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center p-4 ${fullOnPhone ? "max-sm:p-0" : ""}`}
    >
      <div
        className="absolute inset-0 bg-black/50 backdrop-blur-sm"
        onClick={onClose}
        aria-hidden
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={`relative flex w-full max-w-md flex-col rounded-card bg-surface p-5 shadow-lift ring-1 ring-line sm:p-6 ${fullOnPhone ? "max-sm:h-dvh max-sm:max-h-none max-sm:max-w-none max-sm:rounded-none" : ""} max-h-[calc(100dvh-2rem)] ${fullOnPhone ? "max-sm:max-h-none" : ""}`}
      >
        <h2 id={titleId} className="shrink-0 text-section text-ink">
          {title}
        </h2>
        <div className="mt-3 min-h-0 flex-1 overflow-y-auto overscroll-contain text-secondary text-ink">
          {children}
        </div>
        {footer && (
          <div className="mt-5 flex shrink-0 flex-wrap justify-end gap-2">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
/**
 * The inner component holds the typed word and the reason. Because the whole thing unmounts
 * when the dialog closes, the fields always start empty next time, with no effect needed.
 */
export function ConfirmDialog(props) {
  if (!props.open) return null;
  return <ConfirmDialogInner {...props} />;
}

function ConfirmDialogInner({
  open,
  title,
  description,
  confirmLabel,
  onConfirm,
  onCancel,
  loading,
  typeToConfirm,
  requireReason,
  onReasonChange,
  tone = "primary",
}) {
  const [typed, setTyped] = useState("");
  const [reason, setReason] = useState("");
  const typedOk = !typeToConfirm || typed === typeToConfirm;
  const reasonOk = !requireReason || reason.trim().length >= 3;
  return (
    <Dialog
      open={open}
      title={title}
      onClose={onCancel}
      footer={
        <>
          <Button variant="secondary" onClick={onCancel} disabled={loading}>
            Cancel
          </Button>
          <Button
            variant={tone === "danger" ? "danger" : "primary"}
            onClick={onConfirm}
            disabled={!typedOk || !reasonOk}
            loading={loading}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <div>{description}</div>
        {requireReason && (
          <Input
            label="Reason (required)"
            value={reason}
            onChange={(e) => {
              setReason(e.target.value);
              onReasonChange?.(e.target.value);
            }}
          />
        )}
        {typeToConfirm && (
          <Input
            label={`Type ${typeToConfirm} to confirm`}
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            autoComplete="off"
          />
        )}
      </div>
    </Dialog>
  );
}
