import { describe, expect, it } from "vitest";

import { AppDatabase } from "../src/storage/database.js";
import type { ScheduledTask } from "@kiss-worker/protocol";

const schedule = {
  kind: "interval" as const,
  intervalMinutes: 60,
  timeZone: "Asia/Shanghai",
};

function task(id: string, nextRunAt: string | null): ScheduledTask {
  return {
    id: id as ScheduledTask["id"],
    title: "Read inbox",
    instruction: "整理今天的收件箱并给出摘要",
    cwd: "/tmp/project",
    schedule,
    status: "active",
    nextRunAt,
    lastRunAt: null,
    createdAt: "2026-09-01T00:00:00.000Z",
    updatedAt: "2026-09-01T00:00:00.000Z",
  };
}

describe("scheduled task storage", () => {
  it("persists schedules and atomically claims a due occurrence once", () => {
    const database = new AppDatabase(":memory:");
    const dueAt = "2026-09-01T01:00:00.000Z";
    database.upsertScheduledTask(task("scheduled-1", dueAt));

    expect(database.claimScheduledTask("scheduled-1", dueAt, dueAt, null)).toBe(
      true,
    );
    expect(database.claimScheduledTask("scheduled-1", dueAt, dueAt, null)).toBe(
      false,
    );

    const execution = {
      id: "execution-1" as never,
      taskId: "scheduled-1" as never,
      status: "running" as const,
      startedAt: dueAt,
    };
    database.addScheduledExecution(execution);
    expect(
      database.finishScheduledExecution(
        "execution-1",
        "succeeded",
        "2026-09-01T01:01:00.000Z",
      ),
    ).toBe(true);
    expect(database.getScheduledTask("scheduled-1")).toMatchObject({
      status: "completed",
      lastExecutionStatus: "succeeded",
    });
    expect(database.listScheduledExecutions("scheduled-1")).toMatchObject([
      { id: "execution-1", status: "succeeded" },
    ]);
    database.close();
  });

  it("keeps recurring tasks active when an execution finishes", () => {
    const database = new AppDatabase(":memory:");
    const dueAt = "2026-09-01T01:00:00.000Z";
    const nextAt = "2026-09-01T02:00:00.000Z";
    database.upsertScheduledTask(task("scheduled-2", dueAt));
    expect(
      database.claimScheduledTask("scheduled-2", dueAt, dueAt, nextAt),
    ).toBe(true);
    database.addScheduledExecution({
      id: "execution-2" as never,
      taskId: "scheduled-2" as never,
      status: "running",
      startedAt: dueAt,
    });
    database.finishScheduledExecution(
      "execution-2",
      "failed",
      "2026-09-01T01:01:00.000Z",
      "Pi unavailable",
    );

    expect(database.getScheduledTask("scheduled-2")).toMatchObject({
      status: "active",
      nextRunAt: nextAt,
      lastExecutionStatus: "failed",
      lastError: "Pi unavailable",
    });
    database.close();
  });

  it("claims a trigger once and leaves it active after execution", () => {
    const database = new AppDatabase(":memory:");
    const taskValue = {
      ...task("scheduled-trigger", null),
      schedule: {
        kind: "trigger" as const,
        trigger: "research.updated",
        timeZone: "Asia/Shanghai",
      },
    };
    const startedAt = "2026-09-01T01:00:00.000Z";
    database.upsertScheduledTask(taskValue);

    expect(database.claimTriggeredScheduledTask(taskValue.id, startedAt)).toBe(
      true,
    );
    expect(database.claimTriggeredScheduledTask(taskValue.id, startedAt)).toBe(
      false,
    );
    database.addScheduledExecution({
      id: "execution-trigger" as never,
      taskId: taskValue.id,
      status: "running",
      startedAt,
    });
    expect(
      database.finishScheduledExecution(
        "execution-trigger",
        "succeeded",
        "2026-09-01T01:01:00.000Z",
        undefined,
        undefined,
        false,
      ),
    ).toBe(true);
    expect(database.getScheduledTask(taskValue.id)).toMatchObject({
      status: "active",
      nextRunAt: null,
      lastExecutionStatus: "succeeded",
    });
    database.close();
  });

  it("recovers executions left running by a previous process", () => {
    const database = new AppDatabase(":memory:");
    const startedAt = "2026-09-01T01:00:00.000Z";
    database.upsertScheduledTask({
      ...task("scheduled-recovery", null),
      schedule: {
        kind: "trigger" as const,
        trigger: "research.updated",
        timeZone: "Asia/Shanghai",
      },
    });
    database.claimTriggeredScheduledTask("scheduled-recovery", startedAt);
    database.addScheduledExecution({
      id: "execution-recovery" as never,
      taskId: "scheduled-recovery" as never,
      status: "running",
      startedAt,
    });

    expect(
      database.recoverScheduledExecutions("2026-09-01T01:02:00.000Z"),
    ).toBe(1);
    expect(database.getScheduledTask("scheduled-recovery")).toMatchObject({
      status: "active",
      nextRunAt: null,
      lastExecutionStatus: "unknown",
    });
    expect(
      database.listScheduledExecutions("scheduled-recovery"),
    ).toMatchObject([
      {
        id: "execution-recovery",
        status: "unknown",
        finishedAt: "2026-09-01T01:02:00.000Z",
      },
    ]);
    expect(
      database.claimTriggeredScheduledTask(
        "scheduled-recovery",
        "2026-09-01T01:03:00.000Z",
      ),
    ).toBe(true);
    database.close();
  });
});
