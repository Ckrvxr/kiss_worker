import { Show, createSignal, onMount } from "solid-js";
import type { ContextSnapshot } from "@kiss-worker/protocol";
import type {
  AgentClient,
  AgentSettings,
} from "../../../client/agent-contract";
import { useI18n } from "../../../i18n/i18n";
import { Icon } from "../../components/Icon";
import { getVisiblePiBuiltinTools } from "./capabilities-data";

type AnalysisState = "loading" | "ready" | "error";

type AnalysisSnapshot = {
  settings: AgentSettings;
  context: ContextSnapshot | undefined;
};

function settingEnabled(
  settings: AgentSettings,
  key: string,
  fallback: boolean,
): boolean {
  const value = settings[key];
  return typeof value === "boolean" ? value : fallback;
}

export function CapabilityAnalysisPanel(props: { agentBridge?: AgentClient }) {
  const { t } = useI18n();
  const [state, setState] = createSignal<AnalysisState>("loading");
  const [snapshot, setSnapshot] = createSignal<AnalysisSnapshot>();
  const tools = getVisiblePiBuiltinTools();

  const load = async () => {
    const bridge = props.agentBridge;
    if (!bridge?.loadSettings && !bridge?.getContextSnapshot) {
      setSnapshot(undefined);
      setState("error");
      return;
    }
    setState("loading");
    try {
      const [settings, context] = await Promise.all([
        bridge.loadSettings?.() ?? Promise.resolve({}),
        bridge.getContextSnapshot?.() ?? Promise.resolve(undefined),
      ]);
      setSnapshot({ settings, context });
      setState("ready");
    } catch {
      setSnapshot(undefined);
      setState("error");
    }
  };

  onMount(() => void load());

  const enabledToolCount = () => {
    const settings = snapshot()?.settings ?? {};
    return tools.filter((tool) =>
      settingEnabled(settings, tool.settingKey, tool.defaultEnabled),
    ).length;
  };

  const contextModuleCount = () =>
    snapshot()?.context?.promptAssembly.modules.length ?? 0;
  const customContextCount = () =>
    snapshot()?.context?.promptAssembly.modules.filter(
      (module) => module.status === "custom",
    ).length ?? 0;

  return (
    <section
      aria-busy={state() === "loading"}
      aria-labelledby="capabilities-analysis-title"
      class="capability-resource-panel capability-analysis-panel"
    >
      <header class="capability-resource-panel__header">
        <div>
          <p class="capability-resource-panel__eyebrow">
            <Icon name="spark" size={15} />
            <span>{t("capabilities.analysis.eyebrow")}</span>
          </p>
          <h2 id="capabilities-analysis-title">
            {t("capabilities.analysis.title")}
          </h2>
          <p class="capability-resource-panel__description">
            {t("capabilities.analysis.description")}
          </p>
        </div>
        <button
          class="settings-action settings-action--muted"
          disabled={state() === "loading"}
          type="button"
          onClick={() => void load()}
        >
          {t("capabilities.analysis.refresh")}
        </button>
      </header>

      <Show when={state() === "loading"}>
        <p class="capability-resource-panel__feedback" role="status">
          {t("capabilities.analysis.loading")}
        </p>
      </Show>
      <Show when={state() === "error"}>
        <p class="capability-resource-panel__feedback" role="status">
          {t("capabilities.analysis.unavailable")}
        </p>
      </Show>
      <Show when={state() === "ready"}>
        <div class="capability-analysis-grid">
          <div class="capability-analysis-stat">
            <strong>{enabledToolCount()}</strong>
            <span>{t("capabilities.analysis.enabledTools")}</span>
          </div>
          <div class="capability-analysis-stat">
            <strong>{contextModuleCount()}</strong>
            <span>{t("capabilities.analysis.contextModules")}</span>
          </div>
          <div class="capability-analysis-stat">
            <strong>{customContextCount()}</strong>
            <span>{t("capabilities.analysis.customModules")}</span>
          </div>
        </div>
        <section
          class="capability-analysis-cache"
          aria-labelledby="capabilities-cache-title"
        >
          <h3 id="capabilities-cache-title">
            {t("capabilities.analysis.cacheTitle")}
          </h3>
          <p>{t("capabilities.analysis.cacheDescription")}</p>
          <ul>
            <li>{t("capabilities.analysis.cacheStablePrefix")}</li>
            <li>{t("capabilities.analysis.cacheSameConversation")}</li>
            <li>{t("capabilities.analysis.cacheHonestMetric")}</li>
          </ul>
        </section>
      </Show>
    </section>
  );
}
