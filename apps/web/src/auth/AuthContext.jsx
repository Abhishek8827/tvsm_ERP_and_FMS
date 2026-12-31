import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { canWith } from "@erp/shared";
import { api, configureAuth } from "../api/client";
import { rememberSchoolId } from "./rememberedSchool";
import { useIdleTimeout } from "./useIdleTimeout";
import {
  clearActive,
  clearAlive,
  isStale,
  markActive,
  markAlive,
  wasClosed,
} from "./lastActive";

export const IDLE_TIMEOUT_MS = 10 * 60 * 1000; // decision: 10 minutes on shared counter PCs

// Give the API a few seconds to come up, then show a helpful status while quietly retrying.
const STARTUP_RETRY = [500, 1000, 2000, 3000];

const RECONNECT_MS = 4000;

const AuthContext = createContext(null);

/** Never reveal whether an email exists: wrong email and wrong password look the same. */
export function friendlyAuthError(err) {
  const code = err?.code ?? "";
  if (
    [
      "auth/invalid-credential",
      "auth/wrong-password",
      "auth/user-not-found",
      "auth/invalid-email",
    ].includes(code)
  ) {
    return "Email or password is incorrect.";
  }
  if (code === "auth/user-disabled")
    return "This account has been deactivated. Please contact the Admin.";
  if (code === "auth/too-many-requests") {
    return "Too many attempts. Please wait a few minutes and try again.";
  }
  if (code === "auth/network-request-failed") {
    return "We couldn't connect to sign-in. Please check your internet connection and try again.";
  }
  return "Could not sign in. Please try again.";
}

/**
 * Session state for the whole app. `status` is one of:
 *   unconfigured  Firebase keys are missing (we say so, no fake login)
 *   loading       checking whether someone is already signed in
 *   signedOut     show the login screen
 *   signedIn      `user` comes from the SERVER (/api/auth/me), never from the browser
 *   error         the server could not be reached; show retry
 */
export function AuthProvider({ service, idleMs = IDLE_TIMEOUT_MS, children }) {
  const [status, setStatus] = useState(service ? "loading" : "unconfigured");
  const [user, setUser] = useState(null);
  const [notice, setNotice] = useState(null);
  const [loadError, setLoadError] = useState(null);
  // Goes up each time the server refuses a sign-in that Firebase accepted (wrong School ID, no
  // access). The login screen watches it to stop its spinner and show the reason.
  const [refusedCount, setRefusedCount] = useState(0);
  const announceLogin = useRef(false);
  const pendingSchoolId = useRef(""); // the School ID typed at this sign-in, checked by the server once
  const [attempt, setAttempt] = useState(0);
  // The server did not answer: we keep the loading screen and try again by ourselves.
  const [reconnecting, setReconnecting] = useState(false);
  const retryTimer = useRef(null);
  const [welcome, setWelcome] = useState(false);
  const dismissWelcome = useCallback(() => setWelcome(false), []);

  // Session events are best-effort audit calls; they must never block signing in or out.
  const sessionEvent = useCallback((event) => {
    return api("/api/auth/session-event", {
      method: "POST",
      body: { event },
    }).catch(() => {});
  }, []);

  useEffect(() => {
    if (!service) return undefined;
    configureAuth(service.getToken, () => {
      setNotice("Your session has expired. Please sign in again.");
      void service.signOut();
    });
    const unsubscribe = service.onChange(async (signedIn) => {
      if (!signedIn) {
        setUser(null);
        setReconnecting(false);
        setWelcome(false);
        setStatus("signedOut");
        return;
      }
      if (announceLogin.current) {
        markActive(); // a fresh sign-in starts a fresh idle clock
        markAlive();
      } else if (wasClosed()) {
        // The browser was closed since this person last used it (no tab has been alive): sign in again.
        clearActive();
        clearAlive();
        setNotice("You were signed out because the browser was closed.");
        await service.signOut();
        return;
      } else if (isStale(idleMs)) {
        // Still signed in on this browser, but nobody was active for the idle limit (page closed,
        // PC asleep, server restarted): ask for the password again.
        clearActive();
        setNotice(
          `You were signed out after ${Math.round(idleMs / 60000)} minutes of inactivity.`,
        );
        await service.signOut();
        return;
      }
      try {
        const { user: me } = await api("/api/auth/me", {
          retryDelays: STARTUP_RETRY,
          schoolId: announceLogin.current ? pendingSchoolId.current : undefined,
        });
        setUser(me);
        setLoadError(null);
        setReconnecting(false);
        setStatus("signedIn");
        if (announceLogin.current) {
          announceLogin.current = false;
          if (pendingSchoolId.current)
            rememberSchoolId(pendingSchoolId.current); // only once the server accepted it
          pendingSchoolId.current = "";
          setWelcome(true); // a fresh sign-in (not a page reload): show the welcome screen once
          void sessionEvent("login");
        }
      } catch (err) {
        if (err.status === 401 || err.status === 403) {
          // Signed in with Firebase but not allowed into this school's system.
          setNotice(err.message);
          if (announceLogin.current) {
            announceLogin.current = false;
            pendingSchoolId.current = "";
            setRefusedCount((n) => n + 1);
          }
          await service.signOut();
        } else if (announceLogin.current) {
          // A fresh sign-in the server could not complete (not running, busy, or an error): say so
          // on the login screen and let the person try again, instead of spinning for ever.
          announceLogin.current = false;
          pendingSchoolId.current = "";
          setNotice(
            [502, 503, 504, 0].includes(err.status)
              ? "The server is not responding right now. Please wait a minute and try again."
              : err.message,
          );
          setRefusedCount((n) => n + 1);
          await service.signOut();
        } else {
          // 502/503/504 or no answer = the API is not up (still starting, or restarting).
          const down = [502, 503, 504, 0].includes(err.status);
          if (down) {
            // Not an error screen: keep loading and ask again every few seconds until it answers.
            setReconnecting(true);
            setStatus("loading");
            clearTimeout(retryTimer.current);
            retryTimer.current = setTimeout(
              () => setAttempt((n) => n + 1),
              RECONNECT_MS,
            );
          } else {
            setLoadError(err.message);
            setStatus("error");
          }
        }
      }
    });
    return () => {
      clearTimeout(retryTimer.current);
      unsubscribe?.();
      configureAuth(null);
    };
  }, [service, sessionEvent, attempt, idleMs]);

  const signIn = useCallback(
    async (email, password, schoolId = "") => {
      setNotice(null);
      announceLogin.current = true;
      pendingSchoolId.current = schoolId.trim().toUpperCase();
      try {
        await service.signIn(email, password);
      } catch (err) {
        announceLogin.current = false;
        throw new Error(friendlyAuthError(err), { cause: err });
      }
    },
    [service],
  );

  /**
   * "Forgot password": Firebase emails a reset link. The answer never says whether the email has
   * an account (same message either way), so nobody can use this to find who is registered.
   */
  const sendPasswordReset = useCallback(
    async (email) => {
      try {
        await service.sendPasswordReset(email);
      } catch (err) {
        const code = err?.code ?? "";
        if (code === "auth/user-not-found" || code === "auth/invalid-email")
          return; // looks the same as success
        if (code === "auth/too-many-requests")
          throw new Error(
            "Too many attempts. Please wait a few minutes and try again.",
            { cause: err },
          );
        if (code === "auth/network-request-failed")
          throw new Error(
            "We couldn't connect. Please check your internet connection and try again.",
            { cause: err },
          );
        throw new Error("Could not send the reset link. Please try again.", {
          cause: err,
        });
      }
    },
    [service],
  );

  const signOut = useCallback(
    async (event = "logout") => {
      if (event) await sessionEvent(event); // while the token is still valid
      clearActive();
      clearAlive();
      await service.signOut();
    },
    [service, sessionEvent],
  );

  useIdleTimeout(status === "signedIn", idleMs, () => {
    setNotice("You were signed out after 10 minutes of inactivity.");
    void signOut("idle_logout");
  });

  const retry = useCallback(() => {
    setStatus("loading");
    setAttempt((n) => n + 1);
  }, []);

  const value = useMemo(
    () => ({
      status,
      user,
      role: user?.role ?? null,
      /** True when the role holds the permission, counting the school's access switches. */
      canDo: (permission) =>
        canWith(user?.role, permission, user?.access ?? []),
      notice,
      refusedCount,
      loadError,
      reconnecting,
      welcome,
      dismissWelcome,
      signIn,
      sendPasswordReset,
      signOut,
      retry,
      setProfile: setUser, // the signed-in person after they edit their own name or photo
    }),
    [
      status,
      user,
      notice,
      refusedCount,
      loadError,
      reconnecting,
      welcome,
      dismissWelcome,
      signIn,
      sendPasswordReset,
      signOut,
      retry,
    ],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}
