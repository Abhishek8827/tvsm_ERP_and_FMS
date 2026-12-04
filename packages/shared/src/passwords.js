/**
 * Shortest allowed password per role (owner's decision, 2026-12-03). Firebase itself never accepts
 * fewer than 6, so the Cashier minimum cannot go lower. Applies to every new or reset password;
 * an older, shorter password keeps working until it is changed.
 */
export const PASSWORD_MIN = { owner: 12, admin: 8, principal: 8, cashier: 6 };

export const passwordMin = (role) => PASSWORD_MIN[role] ?? PASSWORD_MIN.admin;

/** Returns a short message when the password is too short for the role, otherwise undefined. */
export const passwordProblem = (role, password = "") =>
  password.length < passwordMin(role)
    ? `At least ${passwordMin(role)} characters`
    : undefined;
