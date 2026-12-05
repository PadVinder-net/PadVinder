import { describe, expect, test } from "vitest";
import { devHttpsEnv, localName } from "./dev-https-env.ts";

const ports = { mobilePort: "4101", portalPort: "4102" };

describe("devHttpsEnv", () => {
  test("builds origins for every host and both ports", () => {
    expect(devHttpsEnv({ localName: "mac.local", addresses: ["192.168.1.25"], ...ports })).toEqual({
      DEV_HTTPS: "1",
      DEV_HTTPS_HOSTS: "localhost,mac.local,192.168.1.25",
      ALLOWED_ORIGINS:
        "https://localhost:4101,https://localhost:4102,https://mac.local:4101,https://mac.local:4102,https://192.168.1.25:4101,https://192.168.1.25:4102",
      PUBLIC_ORIGIN: "https://mac.local:4101",
      LOGIN_RATE_LIMITS: "on",
    });
  });

  test("works without a network address", () => {
    expect(devHttpsEnv({ localName: "mac.local", addresses: [], ...ports }).DEV_HTTPS_HOSTS).toBe(
      "localhost,mac.local",
    );
  });

  test("drops duplicate hosts", () => {
    expect(
      devHttpsEnv({ localName: "mac.local", addresses: ["10.0.0.2", "10.0.0.2"], ...ports })
        .DEV_HTTPS_HOSTS,
    ).toBe("localhost,mac.local,10.0.0.2");
  });

  test("refuses a missing port", () => {
    expect(() =>
      devHttpsEnv({ localName: "mac.local", addresses: [], ...ports, mobilePort: undefined }),
    ).toThrow(/MOBILE_PORT.*setup-workspace\.sh/);
    expect(() =>
      devHttpsEnv({ localName: "mac.local", addresses: [], ...ports, portalPort: undefined }),
    ).toThrow(/PORTAL_PORT.*setup-workspace\.sh/);
  });

  test("refuses a port that is not an integer", () => {
    expect(() =>
      devHttpsEnv({ localName: "mac.local", addresses: [], ...ports, portalPort: "abc" }),
    ).toThrow(/PORTAL_PORT/);
  });
});

describe("localName", () => {
  test("lowercases and adds .local once", () => {
    expect(localName("MacBook-Pro-9")).toBe("macbook-pro-9.local");
    expect(localName("Mac.local")).toBe("mac.local");
  });
});
