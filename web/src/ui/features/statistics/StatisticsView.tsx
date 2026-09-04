import { createResource, createSignal, Show } from "solid-js";
import { useI18n } from "../../../i18n/i18n";
import type {
  AgentClient,
  AgentSettings,
} from "../../../client/agent-contract";
import type { StatisticsResponse } from "@kiss/protocol";
import { StatisticsActivityCard } from "./StatisticsActivityCard";
import { StatisticsModelCard } from "./StatisticsModelCard";
import { StatisticsSummary } from "./StatisticsSummary";
import { StatisticsTrendCard } from "./StatisticsTrendCard";
import { StatisticsPlanPanel } from "./StatisticsPlanPanel";
import type { ActivityGrouping, TrendRange } from "./statistics-data";
import { PageHeader, SegmentedControl } from "../../components/primitives";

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
        <PageHeader
          class="statistics-view__header"
          eyebrow={t("statistics.eyebrow")}
          id="statistics-title"
          title={t("statistics.title")}
        >
          <nav
            aria-label={t("statistics.viewNavigation")}
            class="statistics-view__tabs"
          >
            <SegmentedControl
              ariaLabel={t("statistics.viewNavigation")}
              options={[
                { label: t("statistics.usageTab"), value: "usage" },
                { label: t("statistics.planTab"), value: "plan" },
              ]}
              value={activeView()}
              onChange={(value) => setActiveView(value)}
            />
          </nav>
        </PageHeader>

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
