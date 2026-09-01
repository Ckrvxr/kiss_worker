import { For, Show, createSignal, onMount } from "solid-js";
import type { PiBuiltinToolName } from "@kiss-worker/protocol";
import type {
  AgentClient,
  AgentSettings,
} from "../../../client/agent-contract";
import { useI18n } from "../../../i18n/i18n";
import { Icon } from "../../components/Icon";
import { getVisiblePiBuiltinTools } from "./capabilities-data";

type CapabilityPack = {
  id: string;
  titleKey: string;
  descriptionKey: string;
  tools: readonly PiBuiltinToolName[];
};

const capabilityPacks: readonly CapabilityPack[] = [
  {
    id: "research",
    titleKey: "capabilities.combos.pack.research.title",
    descriptionKey: "capabilities.combos.pack.research.description",
    tools: ["read", "grep", "find", "ls"],
  },
  {
    id: "development",
    titleKey: "capabilities.combos.pack.development.title",
    descriptionKey: "capabilities.combos.pack.development.description",
    tools: ["read", "write", "edit", "bash", "grep", "find", "ls"],
  },
  {
    id: "system",
    titleKey: "capabilities.combos.pack.system.title",
    descriptionKey: "capabilities.combos.pack.system.description",
    tools: ["read", "write", "edit", "bash", "grep", "find", "ls"],
  },
];

function readPackId(settings: AgentSettings): string | undefined {
  return typeof settings["capability-pack"] === "string"
    ? settings["capability-pack"]
    : undefined;
}

export function CapabilityEmptyState(props: { agentBridge?: AgentClient }) {
  const { t } = useI18n();
  const [activePack, setActivePack] = createSignal<string>();
  const [loading, setLoading] = createSignal(false);
  const [saving, setSaving] = createSignal<string>();
  const [feedback, setFeedback] = createSignal<string>();
  const tools = getVisiblePiBuiltinTools();

  onMount(() => {
    if (!props.agentBridge?.loadSettings) return;
    setLoading(true);
    void props.agentBridge
      .loadSettings()
      .then((settings) => setActivePack(readPackId(settings)))
      .catch(() => setFeedback(t("capabilities.combos.loadFailed")))
      .finally(() => setLoading(false));
  });

  const applyPack = async (pack: CapabilityPack) => {
    const bridge = props.agentBridge;
    if (!bridge?.saveSettings) {
      setFeedback(t("capabilities.combos.unavailable"));
      return;
    }
    setSaving(pack.id);
    setFeedback("");
    const enabledTools = new Set(pack.tools);
    const settings: AgentSettings = {
      "capability-pack": pack.id,
      ...Object.fromEntries(
        tools.map((tool) => [tool.settingKey, enabledTools.has(tool.name)]),
      ),
    };
    try {
      await bridge.saveSettings(settings);
      setActivePack(pack.id);
      setFeedback(t("capabilities.combos.applied", { pack: t(pack.titleKey) }));
    } catch {
      setFeedback(t("capabilities.combos.saveFailed"));
    } finally {
      setSaving(undefined);
    }
  };

  return (
    <section
      aria-labelledby="capabilities-combos-title"
      class="capability-resource-panel capability-packs-panel"
    >
      <header class="capability-resource-panel__header">
        <div>
          <p class="capability-resource-panel__eyebrow">
            <Icon name="puzzle" size={15} />
            <span>{t("capabilities.combos.eyebrow")}</span>
          </p>
          <h2 id="capabilities-combos-title">
            {t("capabilities.combos.title")}
          </h2>
          <p class="capability-resource-panel__description">
            {t("capabilities.combos.description")}
          </p>
        </div>
      </header>

      <Show when={loading()}>
        <p class="capability-resource-panel__feedback" role="status">
          {t("capabilities.combos.loading")}
        </p>
      </Show>
      <div class="capability-pack-list" role="list">
        <For each={capabilityPacks}>
          {(pack) => (
            <article
              class="capability-pack-card"
              classList={{
                "capability-pack-card--active": activePack() === pack.id,
              }}
              role="listitem"
            >
              <div class="capability-pack-card__copy">
                <div class="capability-pack-card__heading">
                  <h3>{t(pack.titleKey)}</h3>
                  <Show when={activePack() === pack.id}>
                    <span class="capability-pack-card__active">
                      {t("capabilities.combos.active")}
                    </span>
                  </Show>
                </div>
                <p>{t(pack.descriptionKey)}</p>
              </div>
              <button
                aria-label={`${t("capabilities.combos.apply")}${t(pack.titleKey)}`}
                class="settings-action"
                disabled={saving() !== undefined}
                type="button"
                onClick={() => void applyPack(pack)}
              >
                {saving() === pack.id
                  ? t("capabilities.combos.applying")
                  : t("capabilities.combos.apply")}
              </button>
            </article>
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
