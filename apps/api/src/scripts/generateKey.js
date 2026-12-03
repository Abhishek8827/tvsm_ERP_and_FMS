/**
 * Makes a new random key for FIELD_ENCRYPTION_KEY. Run it on your own computer, copy the line into
 * Railway's Variables page, and keep a second copy in a password manager. It is shown once here and
 * never saved to a file. If this key is lost, the Aadhaar / PAN / bank numbers cannot be read again.
 *   Run: pnpm --filter @erp/api key:generate
 */
import { randomBytes } from "node:crypto";

console.log(
  "\nFIELD_ENCRYPTION_KEY=" + randomBytes(32).toString("base64") + "\n",
);
console.log(
  "Put this in Railway (Variables) AND in a password manager. Do not paste it in chat or git.\n",
);
