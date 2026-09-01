import { For } from "solid-js";
import { useI18n } from "../../../i18n/i18n";
import type { StatisticsResponse } from "@kiss-worker/protocol";
import {
  formatTokenCount,
  hasStatisticsData,
  modelColor,
} from "./statistics-data";

export function StatisticsModelCard(props: {
  data: StatisticsResponse | null;
}) {
  const { locale, t } = useI18n();
  const models = () => props.data?.models ?? [];
  const total = () => props.data?.summary.totalTokens ?? 0;

  return (
    <section
      aria-labelledby="statistics-model-title"
      class="statistics-card statistics-model-card"
    >
      <h2 id="statistics-model-title">{t("statistics.modelTitle")}</h2>
      {hasStatisticsData(props.data) ? (
        <div class="statistics-model-card__content">
          <div class="statistics-donut-wrap">
            <svg
              aria-label={t("statistics.modelChartLabel")}
              class="statistics-donut"
              role="img"
              viewBox="0 0 180 180"
            >
              <circle class="statistics-donut__track" cx="90" cy="90" r="66" />
              <For each={models()}>
                {(model, index) => (
                  <circle
                    class="statistics-donut__segment"
                    cx="90"
                    cy="90"
                    r="66"
                    pathLength="100"
                    stroke={modelColor(index())}
                    stroke-dasharray={`${(model.tokens / total()) * 100} ${100 - (model.tokens / total()) * 100}`}
                    stroke-dashoffset={
                      -models()
                        .slice(0, index())
                        .reduce(
                          (sum, item) => sum + (item.tokens / total()) * 100,
                          0,
                        )
                    }
                  />
                )}
              </For>
            </svg>
            <div class="statistics-donut__label">
              <strong>{formatTokenCount(total(), locale())}</strong>
              <span>{t("statistics.tokenUnit")}</span>
            </div>
          </div>
          <div
            aria-label={t("statistics.modelListLabel")}
            class="statistics-model-list"
            role="list"
          >
            <For each={models()}>
              {(model, index) => (
                <div class="statistics-model-row" role="listitem">
                  <div class="statistics-model-row__name">
                    <i
                      aria-hidden="true"
                      style={{ "background-color": modelColor(index()) }}
                    />
                    <strong>{model.name}</strong>
                  </div>
                  <strong class="statistics-model-row__share">
                    {((model.tokens / total()) * 100)
                      .toFixed(1)
                      .replace(/\.0$/, "")}
                    %
                  </strong>
                  <span>
                    {formatTokenCount(model.tokens, locale())}{" "}
                    {t("statistics.tokenUnit")}
                  </span>
                </div>
              )}
            </For>
          </div>
        </div>
      ) : (
        <p class="statistics-empty-state" role="status">
          {t("statistics.modelEmpty")}
        </p>
      )}
    </section>
  );
}
