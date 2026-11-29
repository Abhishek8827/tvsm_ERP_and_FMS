const KEY = "erp.schoolId";

/** The School ID last used to sign in on this device (the person chose to remember it). */
export function getRememberedSchoolId() {
  try {
    return localStorage.getItem(KEY) ?? "";
  } catch {
    return "";
  }
}

export function rememberSchoolId(id) {
  try {
    localStorage.setItem(KEY, id);
  } catch {
    /* private window or blocked storage: the person simply types it next time */
  }
}
