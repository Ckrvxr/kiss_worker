import { For, Show, createSignal, onMount } from "solid-js";
import type {
  AgentClient,
  AgentSettings,
} from "../../../client/agent-contract";
import { useI18n } from "../../../i18n/i18n";
import { Icon } from "../../components/Icon";
import {
  getPiBuiltinToolDescription,
  getVisiblePiBuiltinTools,
} from "./capabilities-data";

export type ToolManagementPanelProps = {
  agentBridge?: AgentClient;
};

function readBooleanSetting(value: unknown, fallback: boolean): boolean {
  if (typeof value === "boolean") return value;
  if (value === "true") return true;
  if (value === "false") return false;
  return fallback;
}

export function ToolManagementPanel(props: ToolManagementPanelProps) {
  const { t } = useI18n();
  const tools = getVisiblePiBuiltinTools();
  const defaultValues = () =>
    Object.fromEntries(
      tools.map((tool) => [tool.settingKey, tool.defaultEnabled]),
    );
  const [enabledBySetting, setEnabledBySetting] =
    createSignal<Record<string, boolean>>(defaultValues());
  const [loading, setLoading] = createSignal(true);
  const [feedback, setFeedback] = createSignal<string>();

  onMount(() => {
    const bridge = props.agentBridge;
    if (!bridge?.loadSettings) {
      setLoading(false);
      return;
    }

    void bridge
      .loadSettings()
      .then((settings) => {
        setEnabledBySetting(
          Object.fromEntries(
            tools.map((tool) => [
              tool.settingKey,
              readBooleanSetting(
                settings[tool.settingKey],
                tool.defaultEnabled,
              ),
            ]),
          ),
        );
      })
      .catch(() => setFeedback(t("capabilities.tools.loadFailed")))
      .finally(() => setLoading(false));
  });

  const updateTool = (tool: (typeof tools)[number], enabled: boolean) => {
    setEnabledBySetting((current) => ({
      ...current,
      [tool.settingKey]: enabled,
    }));
    const nextSettings: AgentSettings = { [tool.settingKey]: enabled };
    const bridge = props.agentBridge;
    if (bridge?.saveSettings) {
      void bridge
        .saveSettings(nextSettings)
        .then(() => {
          setFeedback(
            t("capabilities.tools.feedback", {
              label: tool.name,
              value: enabled ? t("settings.enabled") : t("settings.disabled"),
            }),
          );
        })
        .catch(() => setFeedback(t("capabilities.tools.saveFailed")));
      return;
    }

    setFeedback(
      t("capabilities.tools.feedback", {
        label: tool.name,
        value: enabled ? t("settings.enabled") : t("settings.disabled"),
      }),
    );
  };

  const enabledCount = () =>
    tools.filter((tool) => enabledBySetting()[tool.settingKey]).length;

  return (
    <section
      aria-labelledby="capabilities-tools-title"
      class="capability-resource-panel capability-tools-panel"
    >
      <header class="capability-resource-panel__header">
        <div>
          <p class="capability-resource-panel__eyebrow">
            <Icon name="tool" size={15} />
            <span>{t("capabilities.tools.eyebrow")}</span>
          </p>
          <h2 id="capabilities-tools-title">{t("capabilities.tab.tools")}</h2>
          <p class="capability-resource-panel__description">
            {t("capabilities.tools.description")}
          </p>
        </div>
        <p class="capability-resource-panel__summary">
          {t("capabilities.tools.enabledCount", {
            enabled: enabledCount(),
            total: tools.length,
          })}
        </p>
      </header>

      <div
        aria-busy={loading()}
        aria-label={t("capabilities.tools.listLabel")}
        class="capability-tools-list"
        role="list"
      >
        <For each={tools}>
          {(tool) => (
            <div class="capability-tool-row" role="listitem">
              <div class="capability-tool-row__icon" aria-hidden="true">
                <Icon name="terminal" size={18} />
              </div>
              <div class="capability-tool-row__copy">
                <strong>{tool.name}</strong>
                <span>{t(`settings.control.${tool.settingKey}`)}</span>
                <small>{getPiBuiltinToolDescription(tool.name)}</small>
              </div>
              <label class="capability-switch">
                <span class="sr-only">
                  {t("capabilities.tools.toggleLabel", { name: tool.name })}
                </span>
                <input
                  aria-label={tool.name}
                  checked={enabledBySetting()[tool.settingKey]}
                  disabled={loading()}
                  type="checkbox"
                  onChange={(event) =>
                    updateTool(tool, event.currentTarget.checked)
                  }
                />
                <span class="capability-switch__track" aria-hidden="true" />
              </label>
            </div>
          )}
        </For>
      </div>

      <Show when={feedback()}>
        {(message) => (
          <p
            aria-label={t("capabilities.feedback")}
            class="capability-resource-panel__feedback"
            role="status"
          >
            {message()}
          </p>
        )}
      </Show>
    </section>
  );
}
