import { parseSessionEntries } from "@earendil-works/pi-coding-agent";
import type {
  StatisticsDateValue,
  StatisticsResponse,
  StatisticsTrendSeries,
} from "@kiss-worker/protocol";
import { existsSync, readFileSync } from "node:fs";

import type { SessionTaskStore } from "./storage-ports.js";
import type { StatisticsQueryPort } from "./transport-ports.js";

const ACTIVITY_DAYS = 371;
const TREND_RANGES = [7, 30] as const;

type UsageRecord = {
  date: string;
  model: string;
  tokens: number;
};

type Clock = () => Date;

function dateKey(timestamp: number): string {
  return new Date(timestamp).toISOString().slice(0, 10);
}

function timestampValue(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

function nonNegativeInteger(value: unknown): number | undefined {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0
    ? value
    : undefined;
}

function usageTokens(usage: unknown): number | undefined {
  if (!usage || typeof usage !== "object") return undefined;
  const record = usage as Record<string, unknown>;
  const total = nonNegativeInteger(record.totalTokens);
  if (total !== undefined) return total;

  const parts = [
    record.input,
    record.output,
    record.cacheRead,
    record.cacheWrite,
  ].map(nonNegativeInteger);
  return parts.every((part) => part !== undefined)
    ? parts.reduce((sum, part) => sum + part!, 0)
    : undefined;
}

function modelName(message: Record<string, unknown>): string | undefined {
  if (typeof message.model !== "string" || message.model.trim() === "") {
    return undefined;
  }
  const model = message.model.trim();
  const provider =
    typeof message.provider === "string" ? message.provider.trim() : "";
  return provider ? `${provider}/${model}` : model;
}

function dayValues(usage: UsageRecord[], now: Date): Map<string, number> {
  const values = new Map<string, number>();
  for (const item of usage) {
    values.set(item.date, (values.get(item.date) ?? 0) + item.tokens);
  }

  const today = dateKey(now.getTime());
  const start = new Date(`${today}T00:00:00.000Z`);
  start.setUTCDate(start.getUTCDate() - (ACTIVITY_DAYS - 1));
  const activity = new Map<string, number>();
  for (let index = 0; index < ACTIVITY_DAYS; index += 1) {
    const date = new Date(start);
    date.setUTCDate(start.getUTCDate() + index);
    const key = dateKey(date.getTime());
    activity.set(key, values.get(key) ?? 0);
  }
  return activity;
}

function streakDays(dates: Set<string>, now: Date): number {
  let current = 0;
  const cursor = new Date(`${dateKey(now.getTime())}T00:00:00.000Z`);
  while (dates.has(dateKey(cursor.getTime()))) {
    current += 1;
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }
  return current;
}

function longestStreakDays(dates: Set<string>): number {
  const sorted = [...dates].sort();
  let longest = 0;
  let current = 0;
  let previous: Date | undefined;
  for (const value of sorted) {
    const date = new Date(`${value}T00:00:00.000Z`);
    if (
      previous &&
      date.getTime() - previous.getTime() === 24 * 60 * 60 * 1000
    ) {
      current += 1;
    } else {
      current = 1;
    }
    longest = Math.max(longest, current);
    previous = date;
  }
  return longest;
}

function rangeSeries(
  usage: UsageRecord[],
  days: number,
  now: Date,
  modelNames: string[],
): StatisticsTrendSeries[] {
  const today = new Date(`${dateKey(now.getTime())}T00:00:00.000Z`);
  const start = new Date(today);
  start.setUTCDate(start.getUTCDate() - (days - 1));
  return modelNames.map((name) => {
    const byDate = new Map<string, number>();
    for (const item of usage) {
      if (item.model !== name) continue;
      byDate.set(item.date, (byDate.get(item.date) ?? 0) + item.tokens);
    }
    const points: StatisticsDateValue[] = [];
    for (let index = 0; index < days; index += 1) {
      const date = new Date(start);
      date.setUTCDate(start.getUTCDate() + index);
      const key = dateKey(date.getTime());
      points.push({ date: key, tokens: byDate.get(key) ?? 0 });
    }
    return { name, points };
  });
}

export class StatisticsService implements StatisticsQueryPort {
  readonly #tasks: Pick<SessionTaskStore, "listTasks">;
  readonly #clock: Clock;

  constructor(
    tasks: Pick<SessionTaskStore, "listTasks">,
    clock: Clock = () => new Date(),
  ) {
    this.#tasks = tasks;
    this.#clock = clock;
  }

  getStatistics(): StatisticsResponse {
    const usage: UsageRecord[] = [];
    const timestampsBySession: number[][] = [];
    const seenFiles = new Set<string>();

    for (const task of this.#tasks.listTasks()) {
      if (
        !task.piSessionFile ||
        seenFiles.has(task.piSessionFile) ||
        !existsSync(task.piSessionFile)
      )
        continue;
      seenFiles.add(task.piSessionFile);
      try {
        const entries = parseSessionEntries(
          readFileSync(task.piSessionFile, "utf8"),
        );
        const sessionTimestamps: number[] = [];
        for (const entry of entries) {
          if (entry.type !== "message") continue;
          const message = entry.message as unknown as Record<string, unknown>;
          const timestamp =
            timestampValue(message.timestamp) ??
            timestampValue(entry.timestamp);
          if (timestamp !== undefined) sessionTimestamps.push(timestamp);
          if (message.role !== "assistant") continue;
          const tokens = usageTokens(message.usage);
          const model = modelName(message);
          if (timestamp === undefined || tokens === undefined || !model)
            continue;
          usage.push({ date: dateKey(timestamp), model, tokens });
        }
        if (sessionTimestamps.length > 1) {
          timestampsBySession.push(sessionTimestamps);
        }
      } catch {
        // A removed or partially-written session must not prevent other data
        // from appearing in the statistics page.
      }
    }

    const totalsByDate = new Map<string, number>();
    const totalsByModel = new Map<string, number>();
    const activeDates = new Set<string>();
    for (const item of usage) {
      totalsByDate.set(
        item.date,
        (totalsByDate.get(item.date) ?? 0) + item.tokens,
      );
      totalsByModel.set(
        item.model,
        (totalsByModel.get(item.model) ?? 0) + item.tokens,
      );
      if (item.tokens > 0) activeDates.add(item.date);
    }

    const now = this.#clock();
    const modelNames = [...totalsByModel.entries()]
      .sort(
        (left, right) => right[1] - left[1] || left[0].localeCompare(right[0]),
      )
      .map(([name]) => name);
    const longestChatSeconds = timestampsBySession.reduce(
      (longest, timestamps) => {
        const start = Math.min(...timestamps);
        const end = Math.max(...timestamps);
        return Math.max(longest, Math.round((end - start) / 1000));
      },
      0,
    );
    const activityMap = dayValues(usage, now);
    const activity = [...activityMap].map(([date, tokens]) => ({
      date,
      tokens,
    }));

    return {
      summary: {
        totalTokens: usage.reduce((sum, item) => sum + item.tokens, 0),
        peakTokens: Math.max(0, ...totalsByDate.values()),
        longestChatSeconds,
        currentStreakDays: streakDays(activeDates, now),
        longestStreakDays: longestStreakDays(activeDates),
      },
      activity,
      models: modelNames.map((name) => ({
        name,
        tokens: totalsByModel.get(name)!,
      })),
      trends: {
        sevenDays: rangeSeries(usage, TREND_RANGES[0], now, modelNames),
        thirtyDays: rangeSeries(usage, TREND_RANGES[1], now, modelNames),
      },
    };
  }
}
