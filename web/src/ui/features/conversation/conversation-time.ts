import type { ConversationMessage } from "./conversation-state";

export const CONVERSATION_TIME_GAP_MS = 30 * 60 * 1000;

export type ConversationTimelineItem =
  | { type: "message"; message: ConversationMessage }
  | { type: "time"; id: string; createdAt: string; label: string };

function timestampMilliseconds(value: string | undefined): number | undefined {
  if (!value?.trim()) return undefined;
  const milliseconds = Date.parse(value);
  return Number.isFinite(milliseconds) ? milliseconds : undefined;
}

function localDateKey(date: Date): number {
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
}

function isSameLocalDate(first: Date, second: Date): boolean {
  return localDateKey(first) === localDateKey(second);
}

export function shouldInsertConversationTime(
  previousCreatedAt: string | undefined,
  createdAt: string | undefined,
): boolean {
  const currentMilliseconds = timestampMilliseconds(createdAt);
  if (currentMilliseconds === undefined) return false;
  if (previousCreatedAt === undefined) return true;

  const previousMilliseconds = timestampMilliseconds(previousCreatedAt);
  if (
    previousMilliseconds === undefined ||
    currentMilliseconds <= previousMilliseconds
  ) {
    return false;
  }

  const previous = new Date(previousMilliseconds);
  const current = new Date(currentMilliseconds);
  return (
    !isSameLocalDate(previous, current) ||
    currentMilliseconds - previousMilliseconds > CONVERSATION_TIME_GAP_MS
  );
}

function formatTime(date: Date, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(date);
}

export function formatConversationTimestamp(
  createdAt: string,
  locale: string,
  now = new Date(),
  yesterdayLabel = locale.startsWith("zh") ? "昨天" : "Yesterday",
  includeDateForToday = false,
): string {
  const milliseconds = timestampMilliseconds(createdAt);
  if (milliseconds === undefined) return "";

  const date = new Date(milliseconds);
  const time = formatTime(date, locale);
  if (isSameLocalDate(date, now) && !includeDateForToday) return time;

  const dayDifference =
    (localDateKey(now) - localDateKey(date)) / (24 * 60 * 60 * 1000);
  if (dayDifference === 1) return `${yesterdayLabel} ${time}`;

  const dateLabel = new Intl.DateTimeFormat(locale, {
    ...(locale.startsWith("zh")
      ? { month: "long" as const }
      : { month: "short" as const }),
    day: "numeric",
    ...(date.getFullYear() !== now.getFullYear()
      ? { year: "numeric" as const }
      : {}),
  }).format(date);
  return `${dateLabel} ${time}`;
}

export function buildConversationTimeline(
  messages: readonly ConversationMessage[],
  locale: string,
  yesterdayLabel = locale.startsWith("zh") ? "昨天" : "Yesterday",
  now = new Date(),
): ConversationTimelineItem[] {
  const timeline: ConversationTimelineItem[] = [];
  let previousCreatedAt: string | undefined;

  for (const message of messages) {
    if (shouldInsertConversationTime(previousCreatedAt, message.createdAt)) {
      const previousMilliseconds = timestampMilliseconds(previousCreatedAt);
      const currentMilliseconds = timestampMilliseconds(message.createdAt);
      const label = formatConversationTimestamp(
        message.createdAt!,
        locale,
        now,
        yesterdayLabel,
        previousMilliseconds !== undefined &&
          currentMilliseconds !== undefined &&
          !isSameLocalDate(
            new Date(previousMilliseconds),
            new Date(currentMilliseconds),
          ),
      );
      if (label) {
        timeline.push({
          type: "time",
          id: `time-${message.id}`,
          createdAt: message.createdAt!,
          label,
        });
      }
    }
    timeline.push({ type: "message", message });
    if (timestampMilliseconds(message.createdAt) !== undefined) {
      previousCreatedAt = message.createdAt;
    }
  }

  return timeline;
}
