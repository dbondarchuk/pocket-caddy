import { describe, expect, it } from "vitest";
import { decryptSecret, encryptSecret } from "../src/secrets/crypto.js";

describe("secret crypto", () => {
  it("round-trips secrets", () => {
    const key = "test-secret-key-32b!!!!!!!!!!!!";
    const plain = "super-secret-api-key";
    const enc = encryptSecret(key, plain);
    expect(enc).not.toContain(plain);
    expect(decryptSecret(key, enc)).toBe(plain);
  });

  it("fails with wrong key", () => {
    const enc = encryptSecret("aaaaaaaaaaaaaaaa", "x");
    expect(() => decryptSecret("bbbbbbbbbbbbbbbb", enc)).toThrow();
  });
});
