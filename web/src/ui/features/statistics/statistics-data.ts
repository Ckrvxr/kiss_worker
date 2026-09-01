import type {
  StatisticsDateValue,
  StatisticsResponse,
  StatisticsTrendSeries,
} from "@kiss-worker/protocol";

export type ActivityGrouping = "daily" | "weekly" | "cumulative";
export type TrendRange = "7" | "30";
export type StatisticsLocale = "zh-CN" | "en-US";

export const modelColors = [
  "#2388f2",
  "#249044",
  "#9d74e9",
  "#ee3a3a",
  "#e98500",
  "#14a6a6",
];

export function hasStatisticsData(data: StatisticsResponse | null): boolean {
  return Boolean(data && data.summary.totalTokens > 0);
}

export function hasActivityData(data: StatisticsResponse | null): boolean {
  return Boolean(data?.activity.some((item) => item.tokens > 0));
}

export function hasTrendData(
  data: StatisticsResponse | null,
  range: TrendRange,
): boolean {
  return Boolean(
    trendSeries(data, range).some((series) =>
      series.points.some((point) => point.tokens > 0),
    ),
  );
}

export function formatTokenCount(
  tokens: number,
  locale: StatisticsLocale = "zh-CN",
): string {
  if (tokens >= 100_000_000) {
    return locale === "zh-CN"
      ? `${trimNumber(tokens / 100_000_000)} 亿`
      : `${trimNumber(tokens / 1_000_000)}M`;
  }
  if (tokens >= 10_000) {
    return locale === "zh-CN"
      ? `${trimNumber(tokens / 10_000)} 万`
      : `${trimNumber(tokens / 1_000)}K`;
  }
  return String(tokens);
}

function trimNumber(value: number): string {
  return value.toFixed(value >= 100 ? 0 : 1).replace(/\.0$/, "");
}

export function formatDuration(
  seconds: number,
  locale: StatisticsLocale = "zh-CN",
): string {
  const minuteUnit = locale === "zh-CN" ? "分钟" : "min";
  const hourUnit = locale === "zh-CN" ? "小时" : "h";
  if (seconds <= 0) return `0 ${minuteUnit}`;
  const minutes = Math.round(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  if (hours === 0) return `${remainingMinutes} ${minuteUnit}`;
  if (remainingMinutes === 0) return `${hours} ${hourUnit}`;
  return `${hours} ${hourUnit} ${remainingMinutes} ${minuteUnit}`;
}

function groupedActivity(
  activity: StatisticsDateValue[],
  grouping: ActivityGrouping,
): number[] {
  if (grouping === "daily") return activity.map((item) => item.tokens);

  if (grouping === "weekly") {
    const weeklyTotals = new Map<number, number>();
    activity.forEach((item, index) => {
      const week = Math.floor(index / 7);
      weeklyTotals.set(week, (weeklyTotals.get(week) ?? 0) + item.tokens);
    });
    return activity.map((_, index) =>
      index % 7 === 0 ? (weeklyTotals.get(Math.floor(index / 7)) ?? 0) : 0,
    );
  }

  let total = 0;
  return activity.map((item) => {
    total += item.tokens;
    return total;
  });
}

export function heatmapRows(
  activity: StatisticsDateValue[] | undefined,
  grouping: ActivityGrouping,
): number[][] {
  if (!activity?.length) return [];
  const values = groupedActivity(activity, grouping);
  const max = Math.max(...values, 0);
  const rows = Array.from({ length: 7 }, () => [] as number[]);
  values.forEach((value, index) => {
    const level =
      value <= 0 || max <= 0
        ? 0
        : value / max <= 0.25
          ? 1
          : value / max <= 0.5
            ? 2
            : value / max <= 0.75
              ? 3
              : 4;
    rows[index % 7]!.push(level);
  });
  return rows;
}

export function activityMonthLabels(
  activity: StatisticsDateValue[] | undefined,
  locale: StatisticsLocale = "zh-CN",
): string[] {
  if (!activity?.length) return [];
  const labels: string[] = [];
  for (const item of activity) {
    const label = new Intl.DateTimeFormat(locale, {
      month: "short",
      timeZone: "UTC",
    }).format(new Date(`${item.date}T00:00:00.000Z`));
    if (labels.at(-1) !== label) labels.push(label);
  }
  return labels.slice(-12);
}

export function modelColor(index: number): string {
  return modelColors[index % modelColors.length]!;
}

export function trendSeries(
  data: StatisticsResponse | null,
  range: TrendRange,
): StatisticsTrendSeries[] {
  if (!data) return [];
  return range === "7" ? data.trends.sevenDays : data.trends.thirtyDays;
}

export function dateLabel(
  value: string,
  locale: StatisticsLocale = "zh-CN",
): string {
  return new Intl.DateTimeFormat(locale, {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${value}T00:00:00.000Z`));
}

export function trendPath(
  points: StatisticsDateValue[],
  maximum: number,
): string {
  if (!points.length) return "";
  const width = 314;
  const height = 190;
  const startX = 24;
  const baseline = 234;
  const denominator = Math.max(points.length - 1, 1);
  return points
    .map((point, index) => {
      const x = startX + (index * width) / denominator;
      const y = baseline - (point.tokens / Math.max(maximum, 1)) * height;
      return `${index === 0 ? "M" : "L"}${x.toFixed(2)} ${y.toFixed(2)}`;
    })
    .join(" ");
}
