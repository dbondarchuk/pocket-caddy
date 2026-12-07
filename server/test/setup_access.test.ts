import { describe, expect, it } from "vitest";
import { assertSetupAccess, isIpInCidrs } from "../src/auth/setup.js";

describe("setup access", () => {
  it("allows private LAN IPs by default", () => {
    expect(isIpInCidrs("192.168.1.10", ["192.168.0.0/16"])).toBe(true);
    expect(isIpInCidrs("8.8.8.8", ["192.168.0.0/16"])).toBe(false);
  });

  it("accepts setup secret from anywhere", () => {
    const ok = assertSetupAccess({
      remoteIp: "8.8.8.8",
      allowedCidrs: ["192.168.0.0/16"],
      setupSecret: "sekret",
      providedSecret: "sekret",
    });

    expect(ok.ok).toBe(true);
  });

  it("rejects public IP without secret", () => {
    const ok = assertSetupAccess({
      remoteIp: "8.8.8.8",
      allowedCidrs: ["192.168.0.0/16"],
      setupSecret: "",
      providedSecret: undefined,
    });

    expect(ok.ok).toBe(false);
  });
});
