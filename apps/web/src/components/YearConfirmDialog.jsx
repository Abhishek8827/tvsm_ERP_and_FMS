import { useState } from "react";
import { Button, Dialog, Input } from "./ui";

const onlyDigits = (v) => v.replace(/\D/g, "").slice(0, 4);

/**
 * Last step before an action that cannot be undone (closing a session, applying a promotion):
 * the Admin types the year and the 4-digit Settings PIN. The server checks both again; this only
 * keeps the button off until they are filled in. The inner part unmounts with the dialog, so the
 * PIN never stays in memory after it is closed.
 */
export function YearConfirmDialog(props) {
  if (!props.open) return null;
  return <Inner {...props} />;
}

function Inner({
  title,
  year,
  children,
  confirmLabel,
  busy,
  error,
  onConfirm,
  onClose,
}) {
  const [typed, setTyped] = useState("");
  const [pin, setPin] = useState("");
  const ready = typed.trim() === year && pin.length === 4;
  return (
    <Dialog
      open
      title={title}
      onClose={busy ? () => {} : onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button
            variant="danger"
            loading={busy}
            disabled={!ready}
            onClick={() => onConfirm({ confirmText: typed.trim(), pin })}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        {children}
        <Input
          label={`Type ${year} to confirm`}
          value={typed}
          autoComplete="off"
          onChange={(e) => setTyped(e.target.value)}
        />
        <Input
          label="Settings PIN (4 digits)"
          type="password"
          inputMode="numeric"
          autoComplete="off"
          value={pin}
          onChange={(e) => setPin(onlyDigits(e.target.value))}
        />
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  );
}
