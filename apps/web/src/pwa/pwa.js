import { useEffect, useState } from "react";

const UPDATE_EVENT = "erp:sw-update";
const INSTALL_EVENT = "erp:install-available";
let waitingWorker = null;
let deferredInstall = null;

/** A new version is downloaded and waiting for the user to accept it. */
function announceUpdate(worker) {
  waitingWorker = worker;
  window.dispatchEvent(new Event(UPDATE_EVENT));
}

/**
 * Registers /sw.js (production only). When a new version has downloaded, an event tells the page to show the
 * "Update" prompt; nothing reloads by itself. Returns the registration, or null when there is no service worker support.
 */
export async function registerServiceWorker({
  enabled = import.meta.env.PROD,
} = {}) {
  if (!enabled || !("serviceWorker" in navigator)) return null;
  try {
    const reg = await navigator.serviceWorker.register("/sw.js");
    if (reg.waiting && navigator.serviceWorker.controller)
      announceUpdate(reg.waiting);
    reg.addEventListener("updatefound", () => {
      const next = reg.installing;
      if (!next) return;
      next.addEventListener("statechange", () => {
        // "installed" with an existing controller = an update (the first install has no controller)
        if (next.state === "installed" && navigator.serviceWorker.controller)
          announceUpdate(next);
      });
    });
    return reg;
  } catch {
    return null; // the app works without it
  }
}

/** Switch to the waiting version and reload once it has taken over. */
export function applyUpdate() {
  if (!waitingWorker) return;
  navigator.serviceWorker.addEventListener(
    "controllerchange",
    () => window.location.reload(),
    { once: true },
  );
  waitingWorker.postMessage({ type: "SKIP_WAITING" });
}

/** The browser offers "install app": keep the event so our own button can use it. */
export function listenForInstall() {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredInstall = e;
    window.dispatchEvent(new Event(INSTALL_EVENT));
  });
  window.addEventListener("appinstalled", () => {
    deferredInstall = null;
    window.dispatchEvent(new Event(INSTALL_EVENT));
  });
}

export function useUpdateAvailable() {
  const [available, setAvailable] = useState(() => waitingWorker !== null);
  useEffect(() => {
    const on = () => setAvailable(true);
    window.addEventListener(UPDATE_EVENT, on);
    return () => window.removeEventListener(UPDATE_EVENT, on);
  }, []);
  return available;
}

/** `canInstall` is true only while the browser is ready to show its install box. */
export function useInstall() {
  const [canInstall, setCanInstall] = useState(() => deferredInstall !== null);
  useEffect(() => {
    const on = () => setCanInstall(deferredInstall !== null);
    window.addEventListener(INSTALL_EVENT, on);
    return () => window.removeEventListener(INSTALL_EVENT, on);
  }, []);
  async function install() {
    if (!deferredInstall) return;
    const prompt = deferredInstall;
    deferredInstall = null;
    setCanInstall(false);
    await prompt.prompt();
  }
  return { canInstall, install };
}

/** Tests only: forget the remembered update / install event. */
export function resetPwaState() {
  waitingWorker = null;
  deferredInstall = null;
}
