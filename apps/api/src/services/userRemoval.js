import { AppError } from "../utils/errors.js";

/**
 * Erase an account that never did anything, so the same email can be created again later.
 * Firebase and our database are two systems with no shared transaction, so the order is chosen so a
 * failure in the middle is always safe and the same call can simply be repeated:
 *   1. switch the account off in our database (it cannot sign in from this moment),
 *   2. delete the Firebase sign-in (already gone = fine),
 *   3. delete our record.
 * If step 2 or 3 fails the person stays switched off, nothing is half-open, and Delete can be pressed again.
 */
export async function removeUserSafely({ userStore, auth, tenantId, target }) {
  await userStore.update(tenantId, target._id, { isActive: false });
  try {
    await auth.deleteUser(target.firebaseUid).catch((err) => {
      if (err?.code !== "auth/user-not-found") throw err;
    });
    await userStore.remove(tenantId, target._id);
  } catch {
    throw new AppError(
      "PARTIAL_DELETE",
      500,
      `${target.name} is switched off but was not fully removed. Press Delete again to finish.`,
    );
  }
}
