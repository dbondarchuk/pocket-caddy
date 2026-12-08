import { describe, expect, it } from "vitest";
import { formatOidcError } from "../src/auth/oidc.js";

describe("formatOidcError", () => {
  it("prefers OAuth error + description from ResponseBodyError-like objects", () => {
    expect(
      formatOidcError({
        message: "server responded with an error in the response body",
        error: "invalid_grant",
        error_description: "redirect_uri mismatch",
      }),
    ).toBe("invalid_grant: redirect_uri mismatch");
  });

  it("falls back to Error.message", () => {
    expect(formatOidcError(new Error("Invalid or expired OIDC state"))).toBe(
      "Invalid or expired OIDC state",
    );
  });
});
