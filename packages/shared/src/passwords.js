/**
 * Shortest allowed password per role (owner's decision, 2026-12-13): Owner 12, school roles 8.
 * Applies to every new or reset password; an older, shorter password keeps working until changed.
 */
export const PASSWORD_MIN = { owner: 12, admin: 8, principal: 8, cashier: 8 };

export const passwordMin = (role) => PASSWORD_MIN[role] ?? PASSWORD_MIN.admin;

/** Returns a short message when the password is too short for the role, otherwise undefined. */
export const passwordProblem = (role, password = "") =>
  password.length < passwordMin(role)
    ? `At least ${passwordMin(role)} characters`
    : undefined;
