import { useMutation, useQuery } from "@tanstack/react-query";
import { KeyRound, Lock } from "lucide-react";
import { useState } from "react";
import { api } from "../../api/client";
import {
  Button,
  Dialog,
  ErrorState,
  Input,
  Spinner,
  useToast,
} from "../../components/ui";
import { errorText } from "../../lib/rupees";

const onlyDigits = (v) => v.replace(/\D/g, "").slice(0, 4);

/** Shown instead of System Settings until the 4-digit PIN is entered (or created, the first time). */
function PinScreen({ isSet, onOpen }) {
  const [pin, setPin] = useState("");
  const [again, setAgain] = useState("");
  const [error, setError] = useState("");
  const go = useMutation({
    mutationFn: async () => {
      if (!isSet)
        await api("/api/settings-lock/setup", {
          method: "POST",
          body: { pin },
        });
      else
        await api("/api/settings-lock/verify", {
          method: "POST",
          body: { pin },
        });
    },
    onSuccess: onOpen,
    onError: (e) => {
      setError(e.fields?.pin ?? errorText(e));
      setPin("");
      setAgain("");
    },
  });
  const ready = pin.length === 4 && (isSet || again === pin);
  const submit = (e) => {
    e.preventDefault();
    if (ready) go.mutate();
  };
  return (
    <div className="flex min-h-[60vh] items-center justify-center">
      <form
        onSubmit={submit}
        className="glass flex w-full max-w-sm flex-col gap-4 rounded-lg p-6 shadow-card"
        aria-label="Settings lock"
      >
        <div className="flex items-center gap-3">
          <span
            aria-hidden="true"
            className="flex h-10 w-10 items-center justify-center rounded-md bg-brand-soft text-brand-ink ring-1 ring-brand/20"
          >
            <Lock size={20} />
          </span>
          <div>
            <h1 className="text-lg font-semibold text-ink">System Settings</h1>
            <p className="text-sm text-ink-muted">
              {isSet
                ? "Enter your 4-digit PIN to open."
                : "Create a 4-digit PIN for this page."}
            </p>
          </div>
        </div>
        <Input
          label={isSet ? "PIN" : "New PIN"}
          type="password"
          inputMode="numeric"
          autoComplete="off"
          autoFocus
          value={pin}
          error={error}
          onChange={(e) => {
            setError("");
            setPin(onlyDigits(e.target.value));
          }}
        />
        {!isSet && (
          <Input
            label="Type the PIN again"
            type="password"
            inputMode="numeric"
            autoComplete="off"
            value={again}
            error={
              again.length === 4 && again !== pin
                ? "The two PINs do not match"
                : undefined
            }
            onChange={(e) => setAgain(onlyDigits(e.target.value))}
          />
        )}
        <Button type="submit" loading={go.isPending} disabled={!ready}>
          {isSet ? "Open Settings" : "Create PIN"}
        </Button>
      </form>
    </div>
  );
}

/** Change the PIN (needs the current one). Opened from the Settings page header. */
export function ChangePinButton() {
  const { notify } = useToast();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ currentPin: "", newPin: "" });
  const [error, setError] = useState("");
  const close = () => {
    setOpen(false);
    setF({ currentPin: "", newPin: "" });
    setError("");
  };
  const save = useMutation({
    mutationFn: () =>
      api("/api/settings-lock/change", { method: "POST", body: f }),
    onSuccess: () => {
      close();
      notify("PIN changed.", "success");
    },
    onError: (e) => setError(errorText(e)),
  });
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        <KeyRound size={16} aria-hidden="true" /> Change PIN
      </Button>
      {open && (
        <Dialog
          open
          title="Change PIN"
          onClose={close}
          footer={
            <>
              <Button variant="secondary" onClick={close}>
                Cancel
              </Button>
              <Button
                loading={save.isPending}
                disabled={f.currentPin.length !== 4 || f.newPin.length !== 4}
                onClick={() => save.mutate()}
              >
                Save PIN
              </Button>
            </>
          }
        >
          <div className="flex flex-col gap-3">
            <Input
              label="Current PIN"
              type="password"
              inputMode="numeric"
              autoComplete="off"
              value={f.currentPin}
              onChange={(e) =>
                setF({ ...f, currentPin: onlyDigits(e.target.value) })
              }
            />
            <Input
              label="New PIN"
              type="password"
              inputMode="numeric"
              autoComplete="off"
              value={f.newPin}
              error={error}
              onChange={(e) => {
                setError("");
                setF({ ...f, newPin: onlyDigits(e.target.value) });
              }}
            />
          </div>
        </Dialog>
      )}
    </>
  );
}

/** The page stays locked until the PIN is accepted; leaving the page (or a refresh) locks it again. */
export function SettingsLockGate({ children }) {
  const [open, setOpen] = useState(false);
  const status = useQuery({
    queryKey: ["settings-lock"],
    queryFn: () => api("/api/settings-lock/status"),
    staleTime: 0,
    gcTime: 0,
  });
  if (open) return children;
  if (status.isPending) return <Spinner label="Checking" />;
  if (status.isError)
    return (
      <ErrorState
        message={errorText(status.error)}
        onRetry={() => void status.refetch()}
      />
    );
  return <PinScreen isSet={status.data.set} onOpen={() => setOpen(true)} />;
}
