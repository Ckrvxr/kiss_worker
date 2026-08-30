import { describe, expect, it } from "vitest";

import {
  buildConversationTimeline,
  formatConversationTimestamp,
  shouldInsertConversationTime,
} from "../src/ui/features/conversation/conversation-time";
import type { ConversationMessage } from "../src/ui/features/conversation/conversation-state";

const timestamp = (minutes: number) =>
  new Date(2026, 7, 30, 10, minutes).toISOString();
const localTimestamp = (
  year: number,
  day: number,
  hour: number,
  minute: number,
) => new Date(year, 7, day, hour, minute).toISOString();

const message = (
  id: string,
  role: ConversationMessage["role"],
  createdAt?: string,
): ConversationMessage => ({
  id,
  role,
  content: id,
  ...(createdAt ? { createdAt } : {}),
});

describe("conversation time separators", () => {
  it("only starts a new same-day segment after more than 30 minutes", () => {
    expect(shouldInsertConversationTime(timestamp(0), timestamp(30))).toBe(
      false,
    );
    expect(shouldInsertConversationTime(timestamp(0), timestamp(31))).toBe(
      true,
    );
  });

  it("always starts a new segment across local calendar days", () => {
    expect(
      shouldInsertConversationTime(
        localTimestamp(2026, 30, 23, 59),
        localTimestamp(2026, 31, 0, 1),
      ),
    ).toBe(true);
  });

  it("does not create a time node for messages without usable timestamps", () => {
    const items = buildConversationTimeline(
      [
        message("first", "user"),
        message("second", "assistant", timestamp(0)),
        message("third", "user", timestamp(31)),
      ],
      "zh-CN",
      "昨天",
      new Date(2026, 7, 30, 12),
    );

    expect(items.map((item) => item.type)).toEqual([
      "message",
      "time",
      "message",
      "time",
      "message",
    ]);
  });

  it("includes the date when a segment crosses into today", () => {
    const items = buildConversationTimeline(
      [
        message("yesterday", "user", localTimestamp(2026, 29, 23, 18)),
        message("today", "assistant", localTimestamp(2026, 30, 0, 1)),
      ],
      "zh-CN",
      "昨天",
      new Date(2026, 7, 30, 12),
    );

    expect(
      items.filter((item) => item.type === "time").map((item) => item.label),
    ).toEqual(["昨天 23:18", "8月30日 00:01"]);
  });

  it("formats today, yesterday, older dates, and cross-year dates", () => {
    const now = new Date(2026, 7, 30, 12);
    expect(
      formatConversationTimestamp(
        localTimestamp(2026, 30, 10, 21),
        "zh-CN",
        now,
        "昨天",
      ),
    ).toBe("10:21");
    expect(
      formatConversationTimestamp(
        localTimestamp(2026, 29, 23, 18),
        "zh-CN",
        now,
        "昨天",
      ),
    ).toBe("昨天 23:18");
    expect(
      formatConversationTimestamp(
        localTimestamp(2026, 28, 21, 6),
        "zh-CN",
        now,
        "昨天",
      ),
    ).toBe("8月28日 21:06");
    expect(
      formatConversationTimestamp(
        localTimestamp(2025, 28, 21, 6),
        "zh-CN",
        now,
        "昨天",
      ),
    ).toBe("2025年8月28日 21:06");
  });
});
