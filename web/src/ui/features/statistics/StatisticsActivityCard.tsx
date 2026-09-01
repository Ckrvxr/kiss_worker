import { For, type Accessor } from "solid-js";
import { useI18n } from "../../../i18n/i18n";
import type { StatisticsResponse } from "@kiss-worker/protocol";
import {
  activityMonthLabels,
  hasActivityData,
  hasStatisticsData,
  heatmapRows,
  type ActivityGrouping,
} from "./statistics-data";

type StatisticsActivityCardProps = {
  grouping: Accessor<ActivityGrouping>;
  onGroupingChange: (grouping: ActivityGrouping) => void;
  data: StatisticsResponse | null;
};

export function StatisticsActivityCard(props: StatisticsActivityCardProps) {
  const { locale, t } = useI18n();
  const groupings = () =>
    [
      ["daily", t("statistics.daily")],
      ["weekly", t("statistics.weekly")],
      ["cumulative", t("statistics.cumulative")],
    ] as const;

  const rows = () => heatmapRows(props.data?.activity, props.grouping());
  const hasData = () => hasActivityData(props.data);

  return (
    <section
      aria-labelledby="statistics-activity-title"
      class="statistics-card statistics-activity-card"
    >
      <header class="statistics-card__header">
        <h2 id="statistics-activity-title">{t("statistics.activityTitle")}</h2>
        <div
          aria-label={t("statistics.activityNavigation")}
          class="statistics-segmented-control"
          role="group"
        >
          <For each={groupings()}>
            {([grouping, label]) => (
              <button
                aria-pressed={props.grouping() === grouping}
                class="statistics-segmented-control__button"
                classList={{ "is-active": props.grouping() === grouping }}
                disabled={!hasData()}
                type="button"
                onClick={() => props.onGroupingChange(grouping)}
              >
                {label}
              </button>
            )}
          </For>
        </div>
      </header>
      {hasData() ? (
        <div
          aria-label={t("statistics.activityDescription")}
          class="statistics-heatmap"
          data-grouping={props.grouping()}
          data-testid="activity-heatmap"
          role="img"
          tabindex="0"
        >
          <div class="statistics-heatmap__grid">
            <For each={rows()}>
              {(row) => (
                <For each={row}>
                  {(level) => (
                    <span class={`statistics-heatmap__cell level-${level}`} />
                  )}
                </For>
              )}
            </For>
          </div>
          <div class="statistics-heatmap__months" aria-hidden="true">
            <For each={activityMonthLabels(props.data?.activity, locale())}>
              {(month) => <span>{month}</span>}
            </For>
          </div>
        </div>
      ) : (
        <p class="statistics-empty-state" role="status">
          {t("statistics.activityEmpty")}
        </p>
      )}
    </section>
  );
}
