import { fireEvent, screen } from "@testing-library/dom";
import { render } from "@solidjs/testing-library";
import { describe, expect, it } from "vitest";
import { I18nProvider } from "../src/i18n/i18n";
import type { StatisticsResponse } from "@kiss-worker/protocol";
import { StatisticsView } from "../src/ui/features/statistics/StatisticsView";

const sampleStatistics: StatisticsResponse = {
  summary: {
    totalTokens: 200,
    peakTokens: 120,
    longestChatSeconds: 4200,
    currentStreakDays: 0,
    longestStreakDays: 2,
  },
  activity: [{ date: "2026-08-30", tokens: 120 }],
  models: [
    { name: "openai/gpt-test", tokens: 120 },
    { name: "openai/mini-test", tokens: 80 },
  ],
  trends: {
    sevenDays: [
      {
        name: "openai/gpt-test",
        points: [{ date: "2026-08-30", tokens: 120 }],
      },
      {
        name: "openai/mini-test",
        points: [{ date: "2026-08-31", tokens: 80 }],
      },
    ],
    thirtyDays: [
      {
        name: "openai/gpt-test",
        points: [{ date: "2026-08-30", tokens: 120 }],
      },
    ],
  },
};

function renderStatistics(data: StatisticsResponse | null = sampleStatistics) {
  return render(() => (
    <I18nProvider initialPreference="zh-CN">
      <StatisticsView data={data} />
    </I18nProvider>
  ));
}

describe("StatisticsView", () => {
  it("renders the usage overview with the four visual sections", () => {
    renderStatistics();

    expect(screen.getByRole("heading", { name: "使用统计" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Token 活动" })).toBeTruthy();
    expect(
      screen.getByRole("heading", { name: "每日 Token 趋势图" }),
    ).toBeTruthy();
    expect(screen.getByRole("heading", { name: "模型用量" })).toBeTruthy();
    expect(screen.getByText("累计 Token 数")).toBeTruthy();
    expect(screen.getByText("最长连续天数")).toBeTruthy();
    expect(screen.getByRole("img", { name: "每日 Token 趋势图" })).toBeTruthy();
    expect(screen.getAllByText("openai/gpt-test").length).toBeGreaterThan(0);
    expect(screen.queryByText("8154.1 万")).toBeNull();
  });

  it("switches activity grouping and trend range", async () => {
    renderStatistics();

    const weekly = screen.getByRole("button", { name: "每周" });
    const monthly = screen.getByRole("button", { name: "近 30 日" });

    await fireEvent.click(weekly);
    expect(weekly.getAttribute("aria-pressed")).toBe("true");
    expect(
      screen.getByTestId("activity-heatmap").getAttribute("data-grouping"),
    ).toBe("weekly");

    await fireEvent.click(monthly);
    expect(monthly.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("trend-chart").getAttribute("data-range")).toBe(
      "30",
    );
  });

  it("keeps the top-level usage view selected", () => {
    renderStatistics();

    expect(
      screen
        .getByRole("button", { name: "应用用量" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
    expect(screen.getByRole("button", { name: "个人套餐" })).toBeTruthy();
  });

  it("opens the local cache and consumption plan", async () => {
    renderStatistics();

    await fireEvent.click(screen.getByRole("button", { name: "个人套餐" }));

    expect(
      screen.getByRole("heading", { name: "消耗与缓存计划" }),
    ).toBeTruthy();
    expect(screen.getByText("仅基于本地配置")).toBeTruthy();
    expect(screen.getByText("由 Pi Agent 管理")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Token 活动" })).toBeNull();
    expect(
      screen
        .getByRole("button", { name: "个人套餐" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
  });

  it("shows an honest empty state when statistics are unavailable", () => {
    renderStatistics(null);

    expect(screen.getByText("暂无统计数据")).toBeTruthy();
    expect(screen.queryByText("8154.1 万")).toBeNull();
    expect(screen.queryByText("openai/gpt-test")).toBeNull();
    expect(screen.queryByTestId("trend-chart")).toBeNull();
  });
});
