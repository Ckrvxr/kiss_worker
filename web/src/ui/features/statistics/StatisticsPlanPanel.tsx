import { Show, createResource } from "solid-js";
import type {
  AgentClient,
  AgentSettings,
} from "../../../client/agent-contract";
import { useI18n } from "../../../i18n/i18n";

type StatisticsPlanPanelProps = {
  agentBridge?: Pick<AgentClient, "loadSettings">;
  settings?: AgentSettings;
};

export function StatisticsPlanPanel(props: StatisticsPlanPanelProps) {
  const { t } = useI18n();
  const [remoteSettings] = createResource(
    () =>
      props.settings === undefined && props.agentBridge?.loadSettings
        ? "settings"
        : undefined,
    () => props.agentBridge?.loadSettings?.() ?? Promise.resolve({}),
  );
  const settings = (): AgentSettings =>
    props.settings !== undefined ? props.settings : (remoteSettings() ?? {});

  return (
    <section
      aria-labelledby="statistics-plan-title"
      class="statistics-plan-panel"
    >
      <div class="statistics-plan-panel__header">
        <div>
          <p class="statistics-card__eyebrow">{t("statistics.planEyebrow")}</p>
          <h2 id="statistics-plan-title">{t("statistics.planTitle")}</h2>
          <p>{t("statistics.planDescription")}</p>
        </div>
        <span class="statistics-plan-panel__badge">
          {t("statistics.planLocalOnly")}
        </span>
      </div>

      <dl class="statistics-plan-panel__facts">
        <div>
          <dt>{t("statistics.plan.prefix")}</dt>
          <dd>{t("statistics.plan.prefixValue")}</dd>
        </div>
        <div>
          <dt>{t("statistics.plan.model")}</dt>
          <dd>{t("statistics.plan.modelValue")}</dd>
        </div>
        <div>
          <dt>{t("statistics.plan.compression")}</dt>
          <dd>{t("statistics.plan.compressionValue")}</dd>
        </div>
      </dl>

      <div class="statistics-plan-panel__settings">
        <h3>{t("statistics.plan.currentSettings")}</h3>
        <Show
          when={!remoteSettings.loading}
          fallback={<p role="status">{t("statistics.plan.loading")}</p>}
        >
          <ul>
            <li>
              <span>{t("statistics.plan.messageDensity")}</span>
              <strong>
                {settings()["message-density"] === "compact"
                  ? t("statistics.plan.compact")
                  : t("statistics.plan.comfortable")}
              </strong>
            </li>
            <li>
              <span>{t("statistics.plan.executionDetails")}</span>
              <strong>
                {settings()["show-execution"] === false
                  ? t("statistics.plan.hidden")
                  : t("statistics.plan.visible")}
              </strong>
            </li>
            <li>
              <span>{t("statistics.plan.smartSuggestions")}</span>
              <strong>
                {settings()["smart-suggestions"] === false
                  ? t("statistics.plan.off")
                  : t("statistics.plan.on")}
              </strong>
            </li>
          </ul>
        </Show>
      </div>

      <p class="statistics-plan-panel__note">
        {t("statistics.plan.honestNote")}
      </p>
    </section>
  );
}
