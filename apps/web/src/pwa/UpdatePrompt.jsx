import { useState } from "react";
import { applyUpdate, useUpdateAvailable } from "./pwa";

/** Small card at the bottom: a new version is ready. The user decides when to reload. */
export function UpdatePrompt() {
  const available = useUpdateAvailable();
  const [later, setLater] = useState(false);
  if (!available || later) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-x-3 bottom-3 z-[60] mx-auto flex max-w-md items-center gap-3 rounded-2xl border border-line bg-white p-3 text-sm text-ink shadow-lg"
    >
      <p className="min-w-0 flex-1">A new version of the app is ready.</p>
      <button
        type="button"
        className="min-h-10 rounded-xl px-3 font-medium text-ink-muted hover:bg-slate-100"
        onClick={() => setLater(true)}
      >
        Later
      </button>
      <button
        type="button"
        className="min-h-10 rounded-xl bg-brand px-4 font-semibold text-white hover:bg-brand-dark"
        onClick={applyUpdate}
      >
        Update
      </button>
    </div>
  );
}
