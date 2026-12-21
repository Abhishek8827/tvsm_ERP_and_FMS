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
      className="fixed inset-x-3 bottom-3 z-[60] mx-auto flex max-w-md items-center gap-3 rounded-lg border border-line bg-surface p-3 text-sm text-ink shadow-lg"
    >
      <p className="min-w-0 flex-1">A new version of the app is ready.</p>
      <button
        type="button"
        className="min-h-10 rounded-md px-3 font-medium text-ink-muted hover:bg-muted"
        onClick={() => setLater(true)}
      >
        Later
      </button>
      <button
        type="button"
        className="min-h-10 rounded-md bg-brand-fill px-4 font-semibold text-white hover:bg-brand-fill-hover"
        onClick={applyUpdate}
      >
        Update
      </button>
    </div>
  );
}
