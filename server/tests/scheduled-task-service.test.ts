import { describe, expect, it, vi } from "vitest";
import type { ScheduledExecution, ScheduledTask } from "@kiss-worker/protocol";

import { ScheduledTaskRunner } from "../src/application/scheduled-task-runner.js";
import {
  nextScheduledRun,
  ScheduledTaskService,
} from "../src/application/scheduled-task-service.js";
import { AppDatabase } from "../src/storage/database.js";

const now = new Date("2026-09-01T00:00:00.000Z");

function executionCount(service: ScheduledTaskService, taskId: string): number {
  const executions = service.snapshot().executions as unknown as Record<
    string,
    unknown[]
  >;
  return executions[taskId]?.length ?? 0;
}

function schedule(kind: "once" | "interval" | "daily" | "weekly" | "trigger") {
  if (kind === "once") {
    return {
      kind,
      runAt: "2026-09-01T01:00:00.000Z",
      timeZone: "Asia/Shanghai",
    } as const;
  }
  if (kind === "interval") {
    return { kind, intervalMinutes: 60, timeZone: "Asia/Shanghai" } as const;
  }
  if (kind === "trigger") {
    return {
      kind,
      trigger: "research.updated",
      timeZone: "Asia/Shanghai",
    } as const;
  }
  return {
    kind,
    timeOfDay: "09:00",
    ...(kind === "weekly" ? { weekday: 2 } : {}),
    timeZone: "Asia/Shanghai",
  } as const;
}

describe("scheduled task service", () => {
  it("calculates calendar and interval occurrences from the selected timezone", () => {
    expect(nextScheduledRun(schedule("interval"), now)).toBe(
      "2026-09-01T01:00:00.000Z",
    );
    expect(nextScheduledRun(schedule("daily"), now)).toBe(
      "2026-09-01T01:00:00.000Z",
    );
    expect(nextScheduledRun(schedule("weekly"), now)).toBe(
      "2026-09-01T01:00:00.000Z",
    );
    expect(nextScheduledRun(schedule("trigger"), now)).toBeNull();
    expect(
      nextScheduledRun(schedule("once"), new Date("2026-09-01T02:00:00.000Z")),
    ).toBeNull();
  });

  it("creates, runs, and records a scheduled task", async () => {
    const database = new AppDatabase(":memory:");
    const createSession = vi.fn(async () => ({ id: "session-scheduled-1" }));
    const service = new ScheduledTaskService({
      store: database,
      sessions: { createSession },
      clock: () => now,
    });

    const task = (await service.dispatch({
      type: "scheduled-task.create",
      taskId: "scheduled-service-1" as never,
      title: "整理资料",
      instruction: "整理今天的研究资料并输出摘要",
      cwd: "/tmp",
      schedule: schedule("interval"),
    })) as ScheduledTask;

    expect(task.status).toBe("active");
    expect(task.nextRunAt).toBe("2026-09-01T01:00:00.000Z");

    const execution = await service.dispatch({
      type: "scheduled-task.run-now",
      taskId: task.id,
    });

    expect(execution).toMatchObject({
      taskId: task.id,
      status: "succeeded",
      sessionId: "session-scheduled-1",
    });
    expect(createSession).toHaveBeenCalledWith({
      title: "[计划] 整理资料",
      cwd: "/tmp",
      prompt: "整理今天的研究资料并输出摘要",
    });
    expect(executionCount(service, String(task.id))).toBe(1);
    expect(database.getScheduledTask(task.id)).toMatchObject({
      lastRunAt: now.toISOString(),
      nextRunAt: "2026-09-01T01:00:00.000Z",
    });
    database.close();
  });

  it("runs active trigger tasks and keeps them available for later events", async () => {
    const database = new AppDatabase(":memory:");
    const createSession = vi.fn(async () => ({ id: "session-trigger-1" }));
    const service = new ScheduledTaskService({
      store: database,
      sessions: { createSession },
      clock: () => now,
    });

    const task = (await service.dispatch({
      type: "scheduled-task.create",
      taskId: "scheduled-service-trigger" as never,
      title: "资料更新",
      instruction: "整理新资料",
      cwd: "/tmp",
      schedule: schedule("trigger"),
    })) as ScheduledTask;

    expect(task).toMatchObject({ status: "active", nextRunAt: null });
    const first = await service.dispatch({
      type: "scheduled-task.trigger",
      trigger: "research.updated",
    });
    const second = await service.dispatch({
      type: "scheduled-task.trigger",
      trigger: "research.updated",
    });

    expect(first).toHaveLength(1);
    expect(second).toHaveLength(1);
    expect(createSession).toHaveBeenCalledTimes(2);
    expect(database.getScheduledTask(task.id)).toMatchObject({
      status: "active",
      nextRunAt: null,
      lastExecutionStatus: "succeeded",
    });
    database.close();
  });

  it("does not duplicate a trigger while its task is still running", async () => {
    const database = new AppDatabase(":memory:");
    const createSession = vi.fn(async () => ({
      id: "session-trigger-concurrent",
    }));
    const service = new ScheduledTaskService({
      store: database,
      sessions: { createSession },
      clock: () => now,
    });
    await service.dispatch({
      type: "scheduled-task.create",
      taskId: "scheduled-service-trigger-concurrent" as never,
      title: "并发触发",
      instruction: "只执行一次",
      cwd: "/tmp",
      schedule: schedule("trigger"),
    });

    const [first, second] = (await Promise.all([
      service.dispatch({
        type: "scheduled-task.trigger",
        trigger: "research.updated",
      }),
      service.dispatch({
        type: "scheduled-task.trigger",
        trigger: "research.updated",
      }),
    ])) as [ScheduledExecution[], ScheduledExecution[]];

    expect(
      [first, second].filter((result) => result.length === 1),
    ).toHaveLength(1);
    expect(createSession).toHaveBeenCalledOnce();
    database.close();
  });

  it("consumes an active one-time task when it is run manually", async () => {
    const database = new AppDatabase(":memory:");
    const createSession = vi.fn(async () => ({ id: "session-scheduled-once" }));
    let current = new Date("2026-09-01T00:00:00.000Z");
    const service = new ScheduledTaskService({
      store: database,
      sessions: { createSession },
      clock: () => current,
    });
    const task = (await service.dispatch({
      type: "scheduled-task.create",
      taskId: "scheduled-service-once" as never,
      title: "一次任务",
      instruction: "整理一次资料",
      cwd: "/tmp",
      schedule: schedule("once"),
    })) as ScheduledTask;

    const execution = await service.dispatch({
      type: "scheduled-task.run-now",
      taskId: task.id,
    });

    expect(execution).toMatchObject({ status: "succeeded" });
    expect(database.getScheduledTask(task.id)).toMatchObject({
      status: "completed",
      nextRunAt: null,
      lastRunAt: current.toISOString(),
    });

    current = new Date("2026-09-01T01:00:00.000Z");
    const runner = new ScheduledTaskRunner({
      service,
      clock: () => current,
    });
    await runner.tick();
    expect(createSession).toHaveBeenCalledOnce();
    runner.stop();
    database.close();
  });

  it("atomically claims due work and advances a recurring task", async () => {
    const database = new AppDatabase(":memory:");
    const createSession = vi.fn(async () => ({ id: "session-scheduled-2" }));
    let current = new Date("2026-09-01T00:00:00.000Z");
    const service = new ScheduledTaskService({
      store: database,
      sessions: { createSession },
      clock: () => current,
    });
    const task = (await service.dispatch({
      type: "scheduled-task.create",
      taskId: "scheduled-service-2" as never,
      title: "定期检查",
      instruction: "检查项目状态",
      cwd: "/tmp",
      schedule: schedule("interval"),
    })) as ScheduledTask;
    const dueAt = task.nextRunAt!;
    current = new Date("2026-09-01T01:00:00.000Z");

    const first = await service.runDue(task.id, dueAt);
    const second = await service.runDue(task.id, dueAt);

    expect(first).toMatchObject({ status: "succeeded" });
    expect(second).toBeUndefined();
    expect(createSession).toHaveBeenCalledOnce();
    expect(database.getScheduledTask(task.id)).toMatchObject({
      status: "active",
      lastExecutionStatus: "succeeded",
      nextRunAt: "2026-09-01T02:00:00.000Z",
    });
    database.close();
  });

  it("marks a failed unattended run without losing the task history", async () => {
    const database = new AppDatabase(":memory:");
    const service = new ScheduledTaskService({
      store: database,
      sessions: {
        createSession: vi.fn(async () => {
          throw new Error("Pi runtime unavailable");
        }),
      },
      clock: () => now,
    });
    const task = (await service.dispatch({
      type: "scheduled-task.create",
      taskId: "scheduled-service-3" as never,
      title: "失败任务",
      instruction: "执行检查",
      cwd: "/tmp",
      schedule: schedule("interval"),
    })) as ScheduledTask;

    const execution = await service.dispatch({
      type: "scheduled-task.run-now",
      taskId: task.id,
    });

    expect(execution).toMatchObject({
      status: "failed",
      error: "Pi runtime unavailable",
    });
    expect(database.getScheduledTask(task.id)).toMatchObject({
      status: "error",
      lastExecutionStatus: "failed",
      lastError: "Pi runtime unavailable",
    });
    database.close();
  });

  it("runs due tasks through the polling runner", async () => {
    const database = new AppDatabase(":memory:");
    const createSession = vi.fn(async () => ({ id: "session-scheduled-4" }));
    let current = new Date("2026-09-01T00:00:00.000Z");
    const service = new ScheduledTaskService({
      store: database,
      sessions: { createSession },
      clock: () => current,
    });
    const task = (await service.dispatch({
      type: "scheduled-task.create",
      taskId: "scheduled-service-4" as never,
      title: "轮询任务",
      instruction: "运行一次",
      cwd: "/tmp",
      schedule: schedule("interval"),
    })) as ScheduledTask;
    current = new Date("2026-09-01T01:00:00.000Z");
    const runner = new ScheduledTaskRunner({
      service,
      clock: () => current,
    });

    await runner.tick();

    expect(createSession).toHaveBeenCalledOnce();
    expect(executionCount(service, String(task.id))).toBe(1);
    runner.stop();
    database.close();
  });
});
