import { EMPLOYEE_CLEARABLE, STUDENT_CLEARABLE } from "@erp/shared";

export { EMPLOYEE_CLEARABLE, STUDENT_CLEARABLE };

/**
 * Helpers for PATCH requests, so editing never loses or invents data:
 *  - clearableShape: the listed optional fields also accept null, meaning "erase this value".
 *  - onlySent: keeps only the fields the caller really sent (schema defaults such as
 *    `isRTE: false` must never overwrite a stored value when the field was left out).
 *  - splitClears: null values become $unset (a real erase), everything else $set.
 */
export const clearableShape = (shape, keys) =>
  Object.fromEntries(keys.map((k) => [k, shape[k].nullable()]));

export const onlySent = (parsed, body) =>
  Object.fromEntries(
    Object.entries(parsed).filter(([k]) => Object.hasOwn(body ?? {}, k)),
  );

export function splitClears(data, clearKeys) {
  const set = {};
  const unset = {};
  for (const [k, v] of Object.entries(data)) {
    if (v === null && clearKeys.includes(k)) unset[k] = "";
    else set[k] = v;
  }
  return { set, unset };
}
