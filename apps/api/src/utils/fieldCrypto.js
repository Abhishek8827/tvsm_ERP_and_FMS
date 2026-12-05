import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";

/**
 * Field encryption for Aadhaar, PAN and bank details (AES-256-GCM).
 *  - The key lives ONLY in the environment (FIELD_ENCRYPTION_KEY = 32 random bytes, base64).
 *  - Stored form: enc:v1:<key id>:<iv>.<tag>.<cipher> (all base64url). The key id says which key
 *    was used, so a key can be replaced later: put the old one in FIELD_ENCRYPTION_KEY_PREVIOUS
 *    and everything keeps opening while new writes use the new key.
 *  - A value that is not in this form is treated as old plain text and returned as it is, so the
 *    switch-over never breaks existing records. (encryptExistingData.js then encrypts them.)
 *  - A wrong or missing key NEVER returns garbage: decrypting throws FIELD_KEY_MISSING.
 */
const PREFIX = "enc:v1:";
let keys = { current: null, byId: new Map() };

const keyId = (buf) =>
  createHash("sha256").update(buf).digest("hex").slice(0, 8);

function parseKey(b64, name) {
  const buf = Buffer.from(String(b64), "base64");
  if (buf.length !== 32)
    throw new Error(
      `${name} must be 32 random bytes in base64 (run: pnpm --filter @erp/api key:generate)`,
    );
  return buf;
}

/** Called once at start-up with the environment. With no key, fields stay plain (dev and tests only). */
export function configureFieldCrypto(env = {}) {
  keys = { current: null, byId: new Map() };
  if (env.FIELD_ENCRYPTION_KEY) {
    const buf = parseKey(env.FIELD_ENCRYPTION_KEY, "FIELD_ENCRYPTION_KEY");
    keys.current = { id: keyId(buf), buf };
    keys.byId.set(keys.current.id, buf);
  }
  if (env.FIELD_ENCRYPTION_KEY_PREVIOUS) {
    const buf = parseKey(
      env.FIELD_ENCRYPTION_KEY_PREVIOUS,
      "FIELD_ENCRYPTION_KEY_PREVIOUS",
    );
    keys.byId.set(keyId(buf), buf);
  }
  return Boolean(keys.current);
}

export const fieldCryptoOn = () => Boolean(keys.current);
export const isEncrypted = (v) => typeof v === "string" && v.startsWith(PREFIX);

export function encryptValue(value) {
  if (value === undefined || value === null || value === "") return value;
  if (!keys.current || isEncrypted(value)) return value;
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keys.current.buf, iv);
  const body = Buffer.concat([
    cipher.update(String(value), "utf8"),
    cipher.final(),
  ]);
  const b = (x) => x.toString("base64url");
  return `${PREFIX}${keys.current.id}:${b(iv)}.${b(cipher.getAuthTag())}.${b(body)}`;
}

export function decryptValue(value) {
  if (!isEncrypted(value)) return value;
  const [id, rest] = [
    value.slice(PREFIX.length, PREFIX.length + 8),
    value.slice(PREFIX.length + 9),
  ];
  const key = keys.byId.get(id);
  if (!key) {
    const err = new Error("The key for this protected field is not available.");
    err.code = "FIELD_KEY_MISSING";
    throw err;
  }
  try {
    const [iv, tag, body] = rest
      .split(".")
      .map((x) => Buffer.from(x, "base64url"));
    const d = createDecipheriv("aes-256-gcm", key, iv);
    d.setAuthTag(tag);
    return Buffer.concat([d.update(body), d.final()]).toString("utf8");
  } catch {
    const err = new Error(
      "A protected field could not be opened (wrong key or damaged data).",
    );
    err.code = "FIELD_KEY_MISSING";
    throw err;
  }
}

/** Encrypts the listed fields of a plain object (returns a copy). */
export function encryptFields(obj, fields) {
  if (!obj) return obj;
  const out = { ...obj };
  for (const f of fields) if (f in out) out[f] = encryptValue(out[f]);
  return out;
}
export function decryptFields(obj, fields) {
  if (!obj) return obj;
  for (const f of fields)
    if (obj[f] !== undefined) obj[f] = decryptValue(obj[f]);
  return obj;
}
/** Encrypts the fields inside a Mongo update ({ $set } or plain). Pipeline updates are left alone. */
export function encryptUpdate(update, fields) {
  if (!update || Array.isArray(update)) return update;
  const out = { ...update };
  for (const op of ["$set", "$setOnInsert"])
    if (out[op]) out[op] = encryptFields(out[op], fields);
  for (const f of fields) if (f in out) out[f] = encryptValue(out[f]);
  return out;
}
