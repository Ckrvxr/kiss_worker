import { describe, expect, it } from "vitest";
import { resolveApplicationLogLevel } from "../src/application/logging.js";

describe("application logging", () => {
  it("keeps normal logging quiet by default", () => {
    expect(resolveApplicationLogLevel({})).toBe("info");
    expect(resolveApplicationLogLevel({ "log-level": "standard" })).toBe(
      "info",
    );
  });

  it("enables debug logs from either supported setting", () => {
    expect(resolveApplicationLogLevel({ "log-level": "verbose" })).toBe(
      "debug",
    );
    expect(resolveApplicationLogLevel({ "log-level": "详细" })).toBe("debug");
    expect(resolveApplicationLogLevel({ "debug-mode": true })).toBe("debug");
  });

  it("does not treat unrelated truthy values as debug mode", () => {
    expect(
      resolveApplicationLogLevel({ "debug-mode": "true", "log-level": "info" }),
    ).toBe("info");
  });
});
