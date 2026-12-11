/**
 * One sign-in account is one person in one place. An email that already belongs to a school login
 * must never also become the Owner (and the other way round): in Firebase they would be the SAME
 * account, so resetting one password would change both and the claims would overwrite each other.
 */

/** Why this email cannot become the Owner, or null when it is free. */
export function ownerEmailProblem({ claims, schoolUser }) {
  if (schoolUser || (claims?.role && claims.role !== "owner"))
    return "This email already belongs to a school login. Use a different email for the Owner.";
  return null;
}

/**
 * Why this school account's sign-in must not be touched (password reset, email change, delete),
 * or null when it is safe. `ownerUser` is the Owner row with the same Firebase account, if any.
 */
export function sharedAccountProblem({ claims, ownerUser, tenantId }) {
  if (ownerUser || claims?.role === "owner")
    return 'This sign-in account is also the Owner\'s login. Click "Separate login" on this person in the Owner panel to give the school login its own email and password.';
  if (claims?.tenantId && claims.tenantId !== tenantId)
    return "This sign-in account belongs to another school. It cannot be changed from here.";
  return null;
}
