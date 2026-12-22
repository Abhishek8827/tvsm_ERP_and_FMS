/**
 * Shortest allowed password per role (owner's decision, 2026-12-13): Owner 12, school roles 8.
 * Applies to every new or reset password; an older, shorter password keeps working until changed.
 */
export const PASSWORD_MIN = {
  owner: 12,
  admin: 8,
  principal: 8,
  cashier: 8,
  accountant: 8,
  teacher: 8,
};

/** An unknown role must fail loudly, never fall back to another role's length (docs/ROLES.md section 5). */
export const passwordMin = (role) => {
  if (!Object.hasOwn(PASSWORD_MIN, role))
    throw new Error(`No password rule for role "${role}"`);
  return PASSWORD_MIN[role];
};

/** Returns a short message when the password is too short for the role, otherwise undefined. */
export const passwordProblem = (role, password = "") => {
  if (!Object.hasOwn(PASSWORD_MIN, role)) return "Unknown role";
  return password.length < passwordMin(role)
    ? `At least ${passwordMin(role)} characters`
    : undefined;
};
