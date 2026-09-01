import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { describe, expect, it } from "vitest";

import { StatisticsService } from "../src/application/statistics-service.js";

describe("StatisticsService", () => {
  it("aggregates usage from Pi session messages", () => {
    const directory = join(tmpdir(), `kiss-worker-statistics-${Date.now()}`);
    mkdirSync(directory, { recursive: true });
    const sessionFile = join(directory, "session.jsonl");
    writeFileSync(
      sessionFile,
      [
        {
          type: "session",
          version: 3,
          id: "pi-session",
          timestamp: "2026-08-30T09:00:00.000Z",
          cwd: "/tmp/project",
        },
        {
          type: "message",
          id: "user-1",
          parentId: null,
          timestamp: "2026-08-30T09:00:00.000Z",
          message: {
            role: "user",
            content: "first",
            timestamp: Date.parse("2026-08-30T09:00:00.000Z"),
          },
        },
        {
          type: "message",
          id: "assistant-1",
          parentId: "user-1",
          timestamp: "2026-08-30T09:30:00.000Z",
          message: {
            role: "assistant",
            content: [{ type: "text", text: "first answer" }],
            provider: "openai",
            model: "gpt-test",
            usage: {
              input: 80,
              output: 40,
              cacheRead: 0,
              cacheWrite: 0,
              totalTokens: 120,
              cost: {
                input: 0,
                output: 0,
                cacheRead: 0,
                cacheWrite: 0,
                total: 0,
              },
            },
            stopReason: "stop",
            timestamp: Date.parse("2026-08-30T09:30:00.000Z"),
          },
        },
        {
          type: "message",
          id: "user-2",
          parentId: "assistant-1",
          timestamp: "2026-08-31T09:00:00.000Z",
          message: {
            role: "user",
            content: "second",
            timestamp: Date.parse("2026-08-31T09:00:00.000Z"),
          },
        },
        {
          type: "message",
          id: "assistant-2",
          parentId: "user-2",
          timestamp: "2026-08-31T10:10:00.000Z",
          message: {
            role: "assistant",
            content: [{ type: "text", text: "second answer" }],
            provider: "openai",
            model: "mini-test",
            usage: {
              input: 50,
              output: 30,
              cacheRead: 0,
              cacheWrite: 0,
              totalTokens: 80,
              cost: {
                input: 0,
                output: 0,
                cacheRead: 0,
                cacheWrite: 0,
                total: 0,
              },
            },
            stopReason: "stop",
            timestamp: Date.parse("2026-08-31T10:10:00.000Z"),
          },
        },
      ]
        .map((entry) => JSON.stringify(entry))
        .join("\n") + "\n",
    );

    const service = new StatisticsService(
      {
        listTasks: () => [
          {
            id: "task-1",
            title: "Task",
            cwd: "/tmp/project",
            piSessionFile: sessionFile,
            createdAt: "2026-08-30T09:00:00.000Z",
            updatedAt: "2026-08-31T10:10:00.000Z",
          },
        ],
      },
      () => new Date("2026-09-01T12:00:00.000Z"),
    );

    const statistics = service.getStatistics();

    expect(statistics.summary).toEqual({
      totalTokens: 200,
      peakTokens: 120,
      longestChatSeconds: 90_600,
      currentStreakDays: 0,
      longestStreakDays: 2,
    });
    expect(statistics.models).toEqual([
      { name: "openai/gpt-test", tokens: 120 },
      { name: "openai/mini-test", tokens: 80 },
    ]);
    expect(statistics.activity).toHaveLength(371);
    expect(
      statistics.activity.find((item) => item.date === "2026-08-30"),
    ).toEqual({ date: "2026-08-30", tokens: 120 });
    expect(statistics.trends.sevenDays).toEqual([
      {
        name: "openai/gpt-test",
        points: expect.arrayContaining([{ date: "2026-08-30", tokens: 120 }]),
      },
      {
        name: "openai/mini-test",
        points: expect.arrayContaining([{ date: "2026-08-31", tokens: 80 }]),
      },
    ]);
  });
});
