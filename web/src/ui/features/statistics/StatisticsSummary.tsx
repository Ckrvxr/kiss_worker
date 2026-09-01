import { useI18n } from "../../../i18n/i18n";
import type { StatisticsResponse } from "@kiss-worker/protocol";
import { formatDuration, formatTokenCount } from "./statistics-data";

export function StatisticsSummary(props: { data: StatisticsResponse | null }) {
  const { locale, t } = useI18n();
  const summary = () => props.data?.summary;
  const value = (display: () => string) => (props.data ? display() : "—");

  return (
    <section
      aria-label={t("statistics.summaryLabel")}
      class="statistics-summary"
    >
      <div class="statistics-summary__item">
        <strong>
          {value(() => formatTokenCount(summary()!.totalTokens, locale()))}
        </strong>
        <span>{t("statistics.totalTokens")}</span>
      </div>
      <div class="statistics-summary__item">
        <strong>
          {value(() => formatTokenCount(summary()!.peakTokens, locale()))}
        </strong>
        <span>{t("statistics.peakTokens")}</span>
      </div>
      <div class="statistics-summary__item">
        <strong>
          {value(() => formatDuration(summary()!.longestChatSeconds, locale()))}
        </strong>
        <span>{t("statistics.longestChat")}</span>
      </div>
      <div class="statistics-summary__item">
        <strong>{value(() => `${summary()!.currentStreakDays} 天`)}</strong>
        <span>{t("statistics.currentStreak")}</span>
      </div>
      <div class="statistics-summary__item">
        <strong>{value(() => `${summary()!.longestStreakDays} 天`)}</strong>
        <span>{t("statistics.longestStreak")}</span>
      </div>
    </section>
  );
}
