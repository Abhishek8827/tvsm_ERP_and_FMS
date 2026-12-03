/**
 * "Last seen active" time, kept in this browser so the 10-minute idle rule also holds when the page
 * was closed, the computer slept, or the local server was restarted. (Firebase keeps the person
 * signed in on this browser; without this, a counter PC would stay signed in for ever.)
 * localStorage can throw (private window, blocked data); then nothing is remembered and the normal
 * in-page idle timer is all there is.
 */
const KEY = "erp.lastActive";

export const markActive = (at = Date.now()) => {
  try {
    localStorage.setItem(KEY, String(at));
  } catch {
    /* not remembered */
  }
};

export const clearActive = () => {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* nothing to clear */
  }
};

/** True when a saved time exists and is older than `idleMs`. No saved time means "not stale". */
export const isStale = (idleMs, now = Date.now()) => {
  try {
    const v = Number(localStorage.getItem(KEY));
    return Number.isFinite(v) && v > 0 && now - v >= idleMs;
  } catch {
    return false;
  }
};

/**
 * Heartbeat: every open tab writes "I am here" every few seconds. A tab that starts and finds the
 * heartbeat older than the grace time knows the browser was closed (or the PC slept) in between, and
 * asks for the password again. While any tab stays open the others see a fresh heartbeat, so all
 * tabs share one sign-in.
 */
const ALIVE_KEY = "erp.alive";
// Hidden tabs are throttled by browsers to about one tick a minute, so allow two.
export const ALIVE_GRACE_MS = 2 * 60 * 1000;

export const markAlive = (at = Date.now()) => {
  try {
    localStorage.setItem(ALIVE_KEY, String(at));
  } catch {
    /* not remembered */
  }
};

export const clearAlive = () => {
  try {
    localStorage.removeItem(ALIVE_KEY);
  } catch {
    /* nothing to clear */
  }
};

/** True when a heartbeat was saved and is older than the grace time. None saved = not gone. */
export const wasClosed = (now = Date.now(), graceMs = ALIVE_GRACE_MS) => {
  try {
    const v = Number(localStorage.getItem(ALIVE_KEY));
    return Number.isFinite(v) && v > 0 && now - v >= graceMs;
  } catch {
    return false;
  }
};
