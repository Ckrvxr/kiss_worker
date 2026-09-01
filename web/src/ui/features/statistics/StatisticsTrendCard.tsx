import { For, type Accessor } from "solid-js";
import { useI18n } from "../../../i18n/i18n";
import type { StatisticsResponse } from "@kiss-worker/protocol";
import {
  dateLabel,
  hasTrendData,
  modelColor,
  trendPath,
  trendSeries,
  type TrendRange,
} from "./statistics-data";

type StatisticsTrendCardProps = {
  range: Accessor<TrendRange>;
  onRangeChange: (range: TrendRange) => void;
  data: StatisticsResponse | null;
};

export function StatisticsTrendCard(props: StatisticsTrendCardProps) {
  const { locale, t } = useI18n();
  const series = () => trendSeries(props.data, props.range());
  const points = () => series()[0]?.points ?? [];
  const trendLabels = () => {
    const values = points();
    if (!values.length) return [];
    const labelCount = Math.min(values.length, 8);
    return Array.from({ length: labelCount }, (_, index) => {
      const pointIndex = Math.round(
        (index * (values.length - 1)) / Math.max(labelCount - 1, 1),
      );
      return dateLabel(values[pointIndex]!.date, locale());
    });
  };
  const maximum = () =>
    Math.max(
      ...series().flatMap((item) => item.points.map((point) => point.tokens)),
      0,
    );

  return (
    <>
      <div class="statistics-toolbar">
        <h2>{t("statistics.timeRange")}</h2>
        <div
          aria-label={t("statistics.rangeNavigation")}
          class="statistics-segmented-control"
          role="group"
        >
          <button
            aria-pressed={props.range() === "7"}
            class="statistics-segmented-control__button"
            classList={{ "is-active": props.range() === "7" }}
            disabled={!hasTrendData(props.data, "7")}
            type="button"
            onClick={() => props.onRangeChange("7")}
          >
            {t("statistics.lastSevenDays")}
          </button>
          <button
            aria-pressed={props.range() === "30"}
            class="statistics-segmented-control__button"
            classList={{ "is-active": props.range() === "30" }}
            disabled={!hasTrendData(props.data, "30")}
            type="button"
            onClick={() => props.onRangeChange("30")}
          >
            {t("statistics.lastThirtyDays")}
          </button>
        </div>
      </div>

      <section
        aria-labelledby="statistics-trend-title"
        class="statistics-card statistics-trend-card"
      >
        <h2 id="statistics-trend-title">{t("statistics.trendTitle")}</h2>
        {hasTrendData(props.data, props.range()) ? (
          <>
            <div
              aria-label={t("statistics.legendLabel")}
              class="statistics-chart-legend"
              role="list"
            >
              <For each={series().slice(0, 6)}>
                {(model, index) => (
                  <span role="listitem">
                    <i
                      aria-hidden="true"
                      style={{ "background-color": modelColor(index()) }}
                    />
                    {model.name}
                  </span>
                )}
              </For>
            </div>
            <div class="statistics-line-chart">
              <svg
                aria-label={t("statistics.trendTitle")}
                data-range={props.range()}
                data-testid="trend-chart"
                role="img"
                viewBox="0 0 362 270"
              >
                <For each={[34, 84, 134, 184, 234]}>
                  {(y) => (
                    <line
                      class="statistics-line-chart__grid"
                      x1="24"
                      x2="338"
                      y1={y}
                      y2={y}
                    />
                  )}
                </For>
                <For each={series().slice(0, 6)}>
                  {(line, index) => (
                    <path
                      d={trendPath(line.points, maximum())}
                      style={{ stroke: modelColor(index()) }}
                    />
                  )}
                </For>
                <For each={trendLabels()}>
                  {(label, index) => (
                    <text
                      x={
                        24 +
                        (index() * 314) / Math.max(trendLabels().length - 1, 1)
                      }
                      y="258"
                    >
                      {label}
                    </text>
                  )}
                </For>
              </svg>
            </div>
          </>
        ) : (
          <p class="statistics-empty-state" role="status">
            {t("statistics.trendEmpty")}
          </p>
        )}
      </section>
    </>
  );
}
