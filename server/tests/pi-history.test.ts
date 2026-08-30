import { describe, expect, it } from "vitest";

import { serializeHistory } from "../src/pi/pi-sdk-adapter.js";

describe("Pi history serialization", () => {
  it("preserves user timestamps and uses the first timestamp for merged assistant segments", () => {
    expect(
      serializeHistory([
        {
          role: "user",
          content: "hello",
          timestamp: 1_756_441_920_000,
        },
        {
          role: "assistant",
          content: [{ type: "text", text: "first" }],
          timestamp: 1_756_441_921_000,
        },
        {
          role: "assistant",
          content: [{ type: "text", text: "second" }],
          timestamp: 1_756_441_922_000,
        },
      ]),
    ).toEqual({
      messages: [
        {
          role: "user",
          content: "hello",
          createdAt: "2025-08-29T04:32:00.000Z",
        },
        {
          role: "assistant",
          content: "first\n\nsecond",
          tools: [],
          createdAt: "2025-08-29T04:32:01.000Z",
        },
      ],
    });
  });

  it("omits invalid or missing timestamps", () => {
    expect(
      serializeHistory([
        { role: "user", content: "missing" },
        { role: "assistant", content: "invalid", timestamp: "not-a-date" },
      ]),
    ).toEqual({
      messages: [
        { role: "user", content: "missing" },
        { role: "assistant", content: "invalid", tools: [] },
      ],
    });
  });
});
