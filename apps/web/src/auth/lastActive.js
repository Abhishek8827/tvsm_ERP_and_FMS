/**
 * "Last seen active" time, kept in this browser so the 10-minute idle rule also holds when the page
 * was closed, the computer slept, or the local server was restarted. (Firebase keeps the person
 * signed in on this browser; without this, a counter PC would stay signed in for ever.)
 * localStorage can throw (private window, blocked data); then nothing is remembered and the normal
 * in-page idle timer is all there is.
 */
const KEY = 'erp.lastActive';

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
