import { randomUUID } from "node:crypto";
import { isAbsolute } from "node:path";

import type {
  ScheduledExecution,
  ScheduledTask,
  ScheduledTaskSchedule,
  ScheduledTasksResponse,
} from "@kiss-worker/protocol";

import type { EventBroadcaster } from "./event-broadcaster.js";
import type {
  CommandDispatchResult,
  ScheduledCommand,
  ScheduledCommandPort,
} from "./command-ports.js";
import type { SessionCreationTarget } from "./session-ports.js";
import type { ScheduledTaskStore } from "./storage-ports.js";
import type { ScheduledTaskManagementPort } from "./transport-ports.js";

const MAX_TITLE_LENGTH = 500;

export type ScheduledTaskClock = () => Date;

function localDateParts(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const values = new Map(
    parts
      .filter(({ type }) => type !== "literal")
      .map(({ type, value }) => [type, Number(value)] as const),
  );
  return {
    year: values.get("year") ?? 0,
    month: values.get("month") ?? 0,
    day: values.get("day") ?? 0,
    hour: values.get("hour") ?? 0,
    minute: values.get("minute") ?? 0,
  };
}

function localWeekday(date: Date, timeZone: string): number {
  const parts = localDateParts(date, timeZone);
  return new Date(Date.UTC(parts.year, parts.month - 1, parts.day)).getUTCDay();
}

function parseTimeOfDay(
  value: string | undefined,
): { hour: number; minute: number } | undefined {
  if (!value || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) return undefined;
  const [hour = 0, minute = 0] = value.split(":").map(Number);
  return { hour, minute };
}

function normalizeSchedule(
  schedule: ScheduledTaskSchedule,
): ScheduledTaskSchedule {
  if (schedule.kind !== "trigger" || schedule.trigger === undefined) {
    return schedule;
  }
  return { ...schedule, trigger: schedule.trigger.trim() };
}

function nextCalendarRun(
  schedule: ScheduledTaskSchedule,
  after: Date,
): string | null {
  const time = parseTimeOfDay(schedule.timeOfDay);
  if (!time) return null;
  const start = new Date(after.getTime() + 60_000);
  for (let offset = 0; offset <= 8 * 24 * 60; offset += 1) {
    const candidate = new Date(start.getTime() + offset * 60_000);
    const parts = localDateParts(candidate, schedule.timeZone);
    if (parts.hour !== time.hour || parts.minute !== time.minute) continue;
    if (
      schedule.kind === "weekly" &&
      schedule.weekday !== localWeekday(candidate, schedule.timeZone)
    ) {
      continue;
    }
    return candidate.toISOString();
  }
  return null;
}

export function nextScheduledRun(
  schedule: ScheduledTaskSchedule,
  after: Date,
): string | null {
  if (schedule.kind === "trigger") return null;
  if (schedule.kind === "once") {
    if (!schedule.runAt) return null;
    const runAt = new Date(schedule.runAt);
    return Number.isNaN(runAt.getTime()) || runAt <= after
      ? null
      : runAt.toISOString();
  }
  if (schedule.kind === "interval") {
    if (!schedule.intervalMinutes) return null;
    return new Date(
      after.getTime() + schedule.intervalMinutes * 60_000,
    ).toISOString();
  }
  return nextCalendarRun(schedule, after);
}

export function validateScheduledTaskInput(input: {
  title: string;
  instruction: string;
  cwd: string;
  schedule: ScheduledTaskSchedule;
}): void {
  if (!input.title.trim()) throw new Error("Scheduled task title is required");
  if (!input.instruction.trim())
    throw new Error("Scheduled task instruction is required");
  if (!isAbsolute(input.cwd.trim()))
    throw new Error("Scheduled task cwd must be an absolute path");
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: input.schedule.timeZone });
  } catch {
    throw new Error("Scheduled task time zone is invalid");
  }

  switch (input.schedule.kind) {
    case "once":
      if (
        !input.schedule.runAt ||
        Number.isNaN(Date.parse(input.schedule.runAt))
      )
        throw new Error("One-time scheduled task requires a valid runAt");
      break;
    case "interval":
      if (
        !Number.isInteger(input.schedule.intervalMinutes) ||
        (input.schedule.intervalMinutes ?? 0) < 1
      ) {
        throw new Error("Interval scheduled task requires intervalMinutes");
      }
      break;
    case "daily":
      if (!parseTimeOfDay(input.schedule.timeOfDay))
        throw new Error("Daily scheduled task requires timeOfDay");
      break;
    case "weekly":
      if (
        !parseTimeOfDay(input.schedule.timeOfDay) ||
        !Number.isInteger(input.schedule.weekday) ||
        (input.schedule.weekday ?? -1) < 0 ||
        (input.schedule.weekday ?? 7) > 6
      ) {
        throw new Error("Weekly scheduled task requires weekday and timeOfDay");
      }
      break;
    case "trigger":
      if (!input.schedule.trigger?.trim())
        throw new Error("Triggered task requires a trigger name");
      if (input.schedule.trigger.trim().length > 256)
        throw new Error("Triggered task trigger name is too long");
      break;
  }
}

export class ScheduledTaskService
  implements ScheduledCommandPort, ScheduledTaskManagementPort
{
  readonly #store: ScheduledTaskStore;
  readonly #sessions: SessionCreationTarget;
  readonly #broadcaster: EventBroadcaster | undefined;
  readonly #clock: ScheduledTaskClock;
  readonly #runningTaskIds = new Set<string>();

  constructor(options: {
    store: ScheduledTaskStore;
    sessions: SessionCreationTarget;
    broadcaster?: EventBroadcaster;
    clock?: ScheduledTaskClock;
  }) {
    this.#store = options.store;
    this.#sessions = options.sessions;
    this.#broadcaster = options.broadcaster;
    this.#clock = options.clock ?? (() => new Date());
  }

  snapshot(): ScheduledTasksResponse {
    const tasks = this.#store.listScheduledTasks();
    const executions = Object.fromEntries(
      tasks.map((task) => [
        task.id,
        this.#store.listScheduledExecutions(task.id),
      ]),
    );
    return { tasks, executions };
  }

  async dispatch(
    command: ScheduledCommand,
  ): Promise<CommandDispatchResult<ScheduledCommand>> {
    switch (command.type) {
      case "scheduled-task.create":
        return this.createTask(command);
      case "scheduled-task.update":
        return this.updateTask(command);
      case "scheduled-task.set-status":
        return this.setStatus(command.taskId, command.status);
      case "scheduled-task.delete":
        return this.deleteTask(command.taskId);
      case "scheduled-task.run-now":
        return await this.runNow(command.taskId);
      case "scheduled-task.trigger":
        return await this.trigger(command.trigger);
      default:
        throw new Error("Unknown scheduled task command");
    }
  }

  async runDue(
    taskId: string,
    expectedNextRunAt: string,
  ): Promise<ScheduledExecution | undefined> {
    const task = this.#store.getScheduledTask(taskId);
    if (
      !task ||
      task.status !== "active" ||
      task.nextRunAt !== expectedNextRunAt
    ) {
      return undefined;
    }
    const now = this.#clock();
    const expectedTime = Date.parse(expectedNextRunAt);
    if (Number.isNaN(expectedTime) || expectedTime > now.getTime()) {
      return undefined;
    }
    const nextRunAt = nextScheduledRun(task.schedule, now);
    if (
      !this.#store.claimScheduledTask(
        task.id,
        expectedNextRunAt,
        now.toISOString(),
        nextRunAt,
      )
    ) {
      return undefined;
    }
    return this.#execute(task, now.toISOString(), nextRunAt);
  }

  async trigger(triggerName: string): Promise<ScheduledExecution[]> {
    const trigger = triggerName.trim();
    if (!trigger) throw new Error("Scheduled task trigger is required");
    if (trigger.length > 256)
      throw new Error("Scheduled task trigger is too long");

    const startedAt = this.#clock().toISOString();
    const candidates = this.#store
      .listScheduledTasks()
      .filter(
        (task) =>
          task.status === "active" &&
          task.schedule.kind === "trigger" &&
          task.schedule.trigger?.trim() === trigger,
      );
    const executions = await Promise.all(
      candidates.map(async (task) => {
        if (!this.#store.claimTriggeredScheduledTask(task.id, startedAt)) {
          return undefined;
        }
        return await this.#execute(task, startedAt, null);
      }),
    );
    return executions.filter(
      (execution): execution is ScheduledExecution => execution !== undefined,
    );
  }

  private createTask(
    command: Extract<ScheduledCommand, { type: "scheduled-task.create" }>,
  ): ScheduledTask {
    const now = this.#clock();
    const schedule = normalizeSchedule(command.schedule);
    validateScheduledTaskInput({ ...command, schedule });
    const nextRunAt = nextScheduledRun(schedule, now);
    const task: ScheduledTask = {
      id: (command.taskId ??
        `scheduled-${Date.now()}-${randomUUID().slice(0, 8)}`) as ScheduledTask["id"],
      title: command.title.trim().slice(0, MAX_TITLE_LENGTH),
      instruction: command.instruction.trim(),
      cwd: command.cwd.trim(),
      schedule,
      status:
        schedule.kind === "trigger"
          ? "active"
          : nextRunAt
            ? "active"
            : "completed",
      nextRunAt,
      lastRunAt: null,
      ...(nextRunAt || schedule.kind === "trigger"
        ? {}
        : { lastExecutionStatus: "skipped" as const }),
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    };
    if (this.#store.getScheduledTask(task.id))
      throw new Error(`Scheduled task already exists: ${task.id}`);
    this.#store.upsertScheduledTask(task);
    this.#publish();
    return task;
  }

  private updateTask(
    command: Extract<ScheduledCommand, { type: "scheduled-task.update" }>,
  ): ScheduledTask {
    const existing = this.#store.getScheduledTask(command.taskId);
    if (!existing)
      throw new Error(`Scheduled task not found: ${command.taskId}`);
    const schedule = normalizeSchedule(command.schedule);
    validateScheduledTaskInput({ ...command, schedule });
    const now = this.#clock();
    const nextRunAt =
      existing.status === "paused"
        ? existing.nextRunAt
        : nextScheduledRun(schedule, now);
    const updated: ScheduledTask = {
      ...existing,
      title: command.title.trim().slice(0, MAX_TITLE_LENGTH),
      instruction: command.instruction.trim(),
      cwd: command.cwd.trim(),
      schedule,
      status: nextRunAt
        ? existing.status === "error"
          ? "active"
          : existing.status
        : schedule.kind === "trigger"
          ? existing.status === "paused"
            ? "paused"
            : "active"
          : "completed",
      nextRunAt,
      updatedAt: now.toISOString(),
      ...(nextRunAt
        ? existing.lastExecutionStatus
          ? { lastExecutionStatus: existing.lastExecutionStatus }
          : {}
        : schedule.kind === "trigger"
          ? {}
          : { lastExecutionStatus: "skipped" as const }),
    };
    this.#store.upsertScheduledTask(updated);
    this.#publish();
    return updated;
  }

  private setStatus(
    taskId: string,
    status: "active" | "paused",
  ): ScheduledTask {
    const task = this.#store.getScheduledTask(taskId);
    if (!task) throw new Error(`Scheduled task not found: ${taskId}`);
    const now = this.#clock();
    const nextRunAt =
      status === "active"
        ? nextScheduledRun(task.schedule, now)
        : task.nextRunAt;
    const updated: ScheduledTask = {
      ...task,
      status:
        task.schedule.kind === "trigger"
          ? status
          : nextRunAt
            ? status
            : "completed",
      nextRunAt: status === "active" ? nextRunAt : task.nextRunAt,
      updatedAt: now.toISOString(),
    };
    this.#store.upsertScheduledTask(updated);
    this.#publish();
    return updated;
  }

  private deleteTask(taskId: string): { ok: true } {
    if (!this.#store.deleteScheduledTask(taskId))
      throw new Error(`Scheduled task not found: ${taskId}`);
    this.#publish();
    return { ok: true };
  }

  private async runNow(taskId: string): Promise<ScheduledExecution> {
    const task = this.#store.getScheduledTask(taskId);
    if (!task) throw new Error(`Scheduled task not found: ${taskId}`);
    if (this.#runningTaskIds.has(task.id))
      throw new Error(`Scheduled task is already running: ${task.id}`);

    const startedAt = this.#clock();
    const startedAtIso = startedAt.toISOString();
    let nextRunAt = task.nextRunAt;
    if (task.status === "active" && task.schedule.kind === "trigger") {
      if (!this.#store.claimTriggeredScheduledTask(task.id, startedAtIso)) {
        throw new Error(
          `Scheduled task changed before it could run: ${task.id}`,
        );
      }
    } else if (task.status === "active" && task.nextRunAt !== null) {
      nextRunAt =
        task.schedule.kind === "once"
          ? null
          : nextScheduledRun(task.schedule, startedAt);
      if (
        !this.#store.claimScheduledTask(
          task.id,
          task.nextRunAt,
          startedAtIso,
          nextRunAt,
        )
      ) {
        throw new Error(
          `Scheduled task changed before it could run: ${task.id}`,
        );
      }
    }

    const execution = await this.#execute(task, startedAtIso, nextRunAt);
    const latest = this.#store.getScheduledTask(task.id);
    if (latest && latest.lastRunAt !== startedAtIso) {
      this.#store.upsertScheduledTask({
        ...latest,
        lastRunAt: startedAtIso,
        updatedAt: execution.finishedAt ?? startedAtIso,
      });
      this.#publish();
    }
    return execution;
  }

  async #execute(
    task: ScheduledTask,
    startedAt: string,
    nextRunAt: string | null,
  ): Promise<ScheduledExecution> {
    if (this.#runningTaskIds.has(task.id))
      throw new Error(`Scheduled task is already running: ${task.id}`);
    this.#runningTaskIds.add(task.id);
    const execution: ScheduledExecution = {
      id: `execution-${Date.now()}-${randomUUID().slice(0, 8)}` as ScheduledExecution["id"],
      taskId: task.id,
      status: "running",
      startedAt,
    };
    this.#store.addScheduledExecution(execution);
    this.#publishExecution(execution);
    try {
      const session = await this.#sessions.createSession({
        title: `[计划] ${task.title}`.slice(0, MAX_TITLE_LENGTH),
        cwd: task.cwd,
        prompt: task.instruction,
      });
      const sessionId =
        typeof session === "object" &&
        session !== null &&
        "id" in session &&
        typeof session.id === "string"
          ? session.id
          : undefined;
      this.#store.finishScheduledExecution(
        execution.id,
        "succeeded",
        this.#clock().toISOString(),
        undefined,
        sessionId,
        task.schedule.kind === "once",
      );
      const finished: ScheduledExecution = {
        ...execution,
        status: "succeeded" as const,
        finishedAt: this.#clock().toISOString(),
        ...(sessionId
          ? {
              sessionId: sessionId as NonNullable<
                ScheduledExecution["sessionId"]
              >,
            }
          : {}),
      };
      this.#publishExecution(finished);
      this.#publish();
      return finished;
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      this.#store.finishScheduledExecution(
        execution.id,
        "failed",
        this.#clock().toISOString(),
        message.slice(0, 4096),
        undefined,
        task.schedule.kind === "once",
      );
      const latest = this.#store.getScheduledTask(task.id);
      if (latest) {
        this.#store.upsertScheduledTask({
          ...latest,
          status: "error",
          nextRunAt,
          updatedAt: this.#clock().toISOString(),
        });
      }
      const failed = {
        ...execution,
        status: "failed" as const,
        finishedAt: this.#clock().toISOString(),
        error: message.slice(0, 4096),
      };
      this.#publishExecution(failed);
      this.#publish();
      return failed;
    } finally {
      this.#runningTaskIds.delete(task.id);
    }
  }

  #publish(): void {
    this.#broadcaster?.incrementRevision();
    this.#broadcaster?.broadcast({
      type: "scheduled.updated",
      payload: this.snapshot(),
    });
  }

  #publishExecution(execution: ScheduledExecution): void {
    this.#broadcaster?.incrementRevision();
    this.#broadcaster?.broadcast({
      type: "scheduled.execution.updated",
      payload: execution,
    });
  }
}
