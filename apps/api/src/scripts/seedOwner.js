/**
 * Protected script: creates (or resets) the platform Owner's login. The Owner is not inside any
 * school. Run:  pnpm --filter @erp/api owner:seed
 *
 * Reads OWNER_EMAIL, OWNER_PASSWORD (at least 12 characters) and OWNER_NAME from the environment
 * only; never prints the password. In production it needs --confirm-production.
 */
import { initFirebaseAuth } from "../auth/firebase.js";
import { loadEnv } from "../config/env.js";
import { connectDb, disconnectDb } from "../db.js";
import { PlatformUser } from "../models/PlatformUser.js";
import { User } from "../models/User.js";
import { ownerEmailProblem } from "../services/ownerGuard.js";

const env = loadEnv();
if (
  env.NODE_ENV === "production" &&
  !process.argv.includes("--confirm-production")
) {
  console.error("Refusing to run in production without --confirm-production.");
  process.exit(1);
}
const email = process.env.OWNER_EMAIL?.trim().toLowerCase();
const password = process.env.OWNER_PASSWORD;
const name = process.env.OWNER_NAME?.trim() || "Owner";
if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
  console.error("Set OWNER_EMAIL to a valid email.");
  process.exit(1);
}
if (!password || password.length < 12) {
  console.error("Set OWNER_PASSWORD to at least 12 characters.");
  process.exit(1);
}

const auth = initFirebaseAuth(env);
if (!auth) {
  console.error("Firebase is not configured.");
  process.exit(1);
}
await connectDb(env.MONGODB_URI, env.MONGODB_DB_NAME);

let fbUser;
try {
  fbUser = await auth.getUserByEmail(email);
  // The same email must not be a school login too: it would be ONE Firebase account for both.
  const schoolUser = await User.collection.findOne({
    $or: [{ firebaseUid: fbUser.uid }, { email }],
  });
  const problem = ownerEmailProblem({
    claims: fbUser.customClaims,
    schoolUser,
  });
  if (problem) {
    console.error(problem);
    await disconnectDb();
    process.exit(1);
  }
  await auth.updateUser(fbUser.uid, {
    password,
    displayName: name,
    disabled: false,
  });
} catch (err) {
  if (err?.code !== "auth/user-not-found") throw err;
  fbUser = await auth.createUser({ email, password, displayName: name });
}
// No tenantId on purpose: the Owner belongs to the platform, not to a school.
await auth.setCustomUserClaims(fbUser.uid, { role: "owner" });
await auth.revokeRefreshTokens(fbUser.uid);
await PlatformUser.updateOne(
  { firebaseUid: fbUser.uid },
  { $set: { email, name, isActive: true } },
  { upsert: true },
);
console.log(`owner <${email}>: ready`);
await disconnectDb();
