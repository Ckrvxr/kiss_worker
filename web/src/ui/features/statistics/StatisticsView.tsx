import { createResource, createSignal, Show } from "solid-js";
import { useI18n } from "../../../i18n/i18n";
import type { AgentClient } from "../../../client/agent-contract";
import type { StatisticsResponse } from "@kiss-worker/protocol";
import { StatisticsActivityCard } from "./StatisticsActivityCard";
import { StatisticsModelCard } from "./StatisticsModelCard";
import { StatisticsSummary } from "./StatisticsSummary";
import { StatisticsTrendCard } from "./StatisticsTrendCard";
import type { ActivityGrouping, TrendRange } from "./statistics-data";

type StatisticsViewProps = {
  agentBridge?: Pick<AgentClient, "getStatistics">;
  data?: StatisticsResponse | null;
};

export function StatisticsView(props: StatisticsViewProps = {}) {
  const { t } = useI18n();
  const [activityGrouping, setActivityGrouping] =
    createSignal<ActivityGrouping>("weekly");
  const [trendRange, setTrendRange] = createSignal<TrendRange>("7");
  const [remoteData] = createResource(
    () =>
      props.data === undefined && props.agentBridge?.getStatistics
        ? "statistics"
        : undefined,
    () => props.agentBridge?.getStatistics?.() ?? Promise.resolve(null),
  );
  const data = () =>
    props.data !== undefined ? props.data : (remoteData() ?? null);

  return (
    <main class="statistics-view" aria-labelledby="statistics-title">
      <div class="statistics-view__content">
        <header class="statistics-view__header">
          <p class="statistics-view__eyebrow">{t("statistics.eyebrow")}</p>
          <div class="statistics-view__title-row">
            <h1 id="statistics-title">{t("statistics.title")}</h1>
            <nav
              aria-label={t("statistics.viewNavigation")}
              class="statistics-view__tabs"
            >
              <button
                aria-pressed="true"
                class="statistics-view__tab statistics-view__tab--active"
                type="button"
              >
                {t("statistics.usageTab")}
              </button>
              <button
                aria-pressed="false"
                class="statistics-view__tab"
                type="button"
              >
                {t("statistics.planTab")}
              </button>
            </nav>
          </div>
        </header>

        <Show
          when={!remoteData.loading}
          fallback={
            <p class="statistics-page-status" role="status">
              {t("statistics.loading")}
            </p>
          }
        >
          <Show when={data() === null}>
            <p class="statistics-page-status" role="status">
              {t("statistics.empty")}
            </p>
          </Show>
          <StatisticsSummary data={data()} />
          <StatisticsActivityCard
            data={data()}
            grouping={activityGrouping}
            onGroupingChange={setActivityGrouping}
          />
          <StatisticsTrendCard
            data={data()}
            range={trendRange}
            onRangeChange={setTrendRange}
          />
          <StatisticsModelCard data={data()} />
        </Show>
      </div>
    </main>
  );
}
