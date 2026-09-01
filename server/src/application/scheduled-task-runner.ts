import type { ScheduledTaskService } from "./scheduled-task-service.js";

export class ScheduledTaskRunner {
  readonly #service: Pick<ScheduledTaskService, "runDue" | "snapshot">;
  readonly #intervalMs: number;
  readonly #clock: () => Date;
  #timer: ReturnType<typeof setInterval> | undefined;
  #ticking = false;

  constructor(options: {
    service: Pick<ScheduledTaskService, "runDue" | "snapshot">;
    intervalMs?: number;
    clock?: () => Date;
  }) {
    this.#service = options.service;
    this.#intervalMs = options.intervalMs ?? 15_000;
    this.#clock = options.clock ?? (() => new Date());
  }

  start(): void {
    if (this.#timer) return;
    void this.tick();
    this.#timer = setInterval(() => void this.tick(), this.#intervalMs);
    this.#timer.unref?.();
  }

  stop(): void {
    if (!this.#timer) return;
    clearInterval(this.#timer);
    this.#timer = undefined;
  }

  async tick(): Promise<void> {
    if (this.#ticking) return;
    this.#ticking = true;
    try {
      const now = this.#clock().getTime();
      const due = this.#service
        .snapshot()
        .tasks.filter(
          (task) =>
            task.status === "active" &&
            task.nextRunAt !== null &&
            Date.parse(task.nextRunAt) <= now,
        );
      await Promise.all(
        due.map(async (task) => {
          if (!task.nextRunAt) return;
          await this.#service.runDue(task.id, task.nextRunAt);
        }),
      );
    } finally {
      this.#ticking = false;
    }
  }
}
