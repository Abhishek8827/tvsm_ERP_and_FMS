import { randomBytes } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import {
  configureFieldCrypto,
  decryptFields,
  decryptValue,
  encryptFields,
  encryptUpdate,
  encryptValue,
  fieldCryptoOn,
  isEncrypted,
} from "./fieldCrypto.js";

const newKey = () => randomBytes(32).toString("base64");
afterEach(() => configureFieldCrypto({}));

describe("field encryption", () => {
  it("with no key nothing changes (dev and tests only)", () => {
    configureFieldCrypto({});
    expect(fieldCryptoOn()).toBe(false);
    expect(encryptValue("123412341234")).toBe("123412341234");
  });
  it("encrypts, never shows the number, and opens it again", () => {
    configureFieldCrypto({ FIELD_ENCRYPTION_KEY: newKey() });
    const stored = encryptValue("123412341234");
    expect(isEncrypted(stored)).toBe(true);
    expect(stored).not.toContain("1234");
    expect(decryptValue(stored)).toBe("123412341234");
    // Same number twice gives different text (random start value), so equal Aadhaars are not visible.
    expect(encryptValue("123412341234")).not.toBe(stored);
  });
  it("leaves empty values and old plain text alone", () => {
    configureFieldCrypto({ FIELD_ENCRYPTION_KEY: newKey() });
    expect(encryptValue("")).toBe("");
    expect(encryptValue(null)).toBeNull();
    expect(decryptValue("987654321098")).toBe("987654321098");
  });
  it("does not encrypt twice", () => {
    configureFieldCrypto({ FIELD_ENCRYPTION_KEY: newKey() });
    const once = encryptValue("ABCDE1234F");
    expect(encryptValue(once)).toBe(once);
  });
  it("a wrong key fails loudly instead of returning garbage", () => {
    configureFieldCrypto({ FIELD_ENCRYPTION_KEY: newKey() });
    const stored = encryptValue("secret");
    configureFieldCrypto({ FIELD_ENCRYPTION_KEY: newKey() });
    expect(() => decryptValue(stored)).toThrow(/key/i);
  });
  it("damaged data is refused", () => {
    configureFieldCrypto({ FIELD_ENCRYPTION_KEY: newKey() });
    const stored = encryptValue("secret");
    const broken =
      stored.slice(0, -3) + (stored.endsWith("AAA") ? "BBB" : "AAA");
    expect(() => decryptValue(broken)).toThrow();
  });
  it("a replaced key still opens old data through the previous key", () => {
    const oldKey = newKey();
    configureFieldCrypto({ FIELD_ENCRYPTION_KEY: oldKey });
    const stored = encryptValue("secret");
    configureFieldCrypto({
      FIELD_ENCRYPTION_KEY: newKey(),
      FIELD_ENCRYPTION_KEY_PREVIOUS: oldKey,
    });
    expect(decryptValue(stored)).toBe("secret");
    expect(encryptValue("x")).not.toBe(stored);
  });
  it("rejects a key of the wrong size", () => {
    expect(() =>
      configureFieldCrypto({ FIELD_ENCRYPTION_KEY: "short" }),
    ).toThrow(/32/);
  });
  it("object and update helpers touch only the listed fields", () => {
    configureFieldCrypto({ FIELD_ENCRYPTION_KEY: newKey() });
    const o = encryptFields({ name: "A", aadhaar: "111122223333" }, [
      "aadhaar",
    ]);
    expect(o.name).toBe("A");
    expect(isEncrypted(o.aadhaar)).toBe(true);
    expect(decryptFields(o, ["aadhaar"]).aadhaar).toBe("111122223333");
    const u = encryptUpdate(
      { $set: { bankAccount: "9999", name: "B" }, $unset: { pan: "" } },
      ["bankAccount"],
    );
    expect(isEncrypted(u.$set.bankAccount)).toBe(true);
    expect(u.$set.name).toBe("B");
    expect(u.$unset).toEqual({ pan: "" });
  });
});
