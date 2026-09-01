import { createResource, createSignal, Show } from "solid-js";
import { useI18n } from "../../../i18n/i18n";
import type {
  AgentClient,
  AgentSettings,
} from "../../../client/agent-contract";
import type { StatisticsResponse } from "@kiss-worker/protocol";
import { StatisticsActivityCard } from "./StatisticsActivityCard";
import { StatisticsModelCard } from "./StatisticsModelCard";
import { StatisticsSummary } from "./StatisticsSummary";
import { StatisticsTrendCard } from "./StatisticsTrendCard";
import { StatisticsPlanPanel } from "./StatisticsPlanPanel";
import type { ActivityGrouping, TrendRange } from "./statistics-data";

type StatisticsViewProps = {
  agentBridge?: Pick<AgentClient, "getStatistics" | "loadSettings">;
  data?: StatisticsResponse | null;
  settings?: AgentSettings;
};

export function StatisticsView(props: StatisticsViewProps = {}) {
  const { t } = useI18n();
  const [activityGrouping, setActivityGrouping] =
    createSignal<ActivityGrouping>("weekly");
  const [trendRange, setTrendRange] = createSignal<TrendRange>("7");
  const [activeView, setActiveView] = createSignal<"usage" | "plan">("usage");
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
                aria-pressed={activeView() === "usage"}
                class="statistics-view__tab"
                classList={{
                  "statistics-view__tab--active": activeView() === "usage",
                }}
                type="button"
                onClick={() => setActiveView("usage")}
              >
                {t("statistics.usageTab")}
              </button>
              <button
                aria-pressed={activeView() === "plan"}
                class="statistics-view__tab"
                classList={{
                  "statistics-view__tab--active": activeView() === "plan",
                }}
                type="button"
                onClick={() => setActiveView("plan")}
              >
                {t("statistics.planTab")}
              </button>
            </nav>
          </div>
        </header>

        <Show
          when={activeView() === "usage"}
          fallback={
            <StatisticsPlanPanel
              agentBridge={props.agentBridge}
              settings={props.settings}
            />
          }
        >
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
        </Show>
      </div>
    </main>
  );
}
