import { describe, expect, it, vi } from "vitest";

describe("i18n module initialization", () => {
  it("does not create reactive computations outside an owner", async () => {
    vi.resetModules();
    const warning = vi.spyOn(console, "warn").mockImplementation(() => {});

    try {
      await import("../src/i18n/i18n");

      expect(
        warning.mock.calls.some(([message]) =>
          String(message).includes("computations created outside"),
        ),
      ).toBe(false);
    } finally {
      warning.mockRestore();
    }
  });
});
