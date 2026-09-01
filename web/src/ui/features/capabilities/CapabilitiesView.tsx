import { For, Match, Switch, createSignal } from "solid-js";
import type { AgentClient } from "../../../client/agent-contract";
import { useI18n } from "../../../i18n/i18n";
import { Icon } from "../../components/Icon";
import { CapabilityAnalysisPanel } from "./CapabilityAnalysisPanel";
import { CapabilityEmptyState } from "./CapabilityEmptyState";
import { capabilityTabs, type CapabilityTab } from "./capabilities-data";
import { ToolManagementWorkspace } from "./ToolManagementWorkspace";
import { SkillManagementPanel } from "../settings/SkillManagementPanel";
import { ContextManagementPanel } from "./ContextManagementPanel";

export type CapabilitiesViewProps = {
  agentBridge?: AgentClient;
};

export function CapabilitiesView(props: CapabilitiesViewProps) {
  const { t } = useI18n();
  const [activeTab, setActiveTab] = createSignal<CapabilityTab>("combos");

  const selectTab = (tab: CapabilityTab) => setActiveTab(tab);
  const moveTab = (event: KeyboardEvent, currentTab: CapabilityTab) => {
    const direction = event.key === "ArrowRight" ? 1 : -1;
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    event.preventDefault();
    const currentIndex = capabilityTabs.findIndex(
      (tab) => tab.id === currentTab,
    );
    const nextIndex =
      (currentIndex + direction + capabilityTabs.length) %
      capabilityTabs.length;
    const nextTab = capabilityTabs[nextIndex];
    if (!nextTab) return;
    selectTab(nextTab.id);
    document.getElementById(`capabilities-tab-${nextTab.id}`)?.focus();
  };

  return (
    <main class="capabilities-view" aria-labelledby="capabilities-title">
      <header class="capabilities-view__header">
        <div class="capabilities-view__title-copy">
          <p class="capabilities-view__eyebrow">
            <Icon name="sparkle-highlight" size={15} />
            <span>{t("capabilities.eyebrow")}</span>
          </p>
          <h1 id="capabilities-title">{t("capabilities.title")}</h1>
          <p class="capabilities-view__subtitle">
            {t("capabilities.subtitle")}
          </p>
        </div>
        <div class="capabilities-view__header-mark" aria-hidden="true">
          <Icon name="spark" size={29} />
        </div>
      </header>

      <nav
        aria-label={t("capabilities.navigation")}
        class="capabilities-tabs"
        role="tablist"
      >
        <For each={capabilityTabs}>
          {(tab) => (
            <button
              id={`capabilities-tab-${tab.id}`}
              aria-controls={`capabilities-panel-${tab.id}`}
              aria-selected={activeTab() === tab.id}
              class="capabilities-tab"
              classList={{ "capabilities-tab--active": activeTab() === tab.id }}
              role="tab"
              tabindex={activeTab() === tab.id ? 0 : -1}
              type="button"
              onClick={() => selectTab(tab.id)}
              onKeyDown={(event) => moveTab(event, tab.id)}
            >
              <Icon name={tab.icon} size={17} />
              <span>{t(tab.labelKey)}</span>
            </button>
          )}
        </For>
      </nav>

      <section
        id={`capabilities-panel-${activeTab()}`}
        aria-labelledby={`capabilities-tab-${activeTab()}`}
        class="capabilities-view__panel"
        role="tabpanel"
        tabindex="0"
      >
        <Switch>
          <Match when={activeTab() === "combos"}>
            <CapabilityEmptyState agentBridge={props.agentBridge} />
          </Match>
          <Match when={activeTab() === "tools"}>
            <ToolManagementWorkspace agentBridge={props.agentBridge} />
          </Match>
          <Match when={activeTab() === "skills"}>
            <section
              aria-labelledby="capabilities-skills-title"
              class="capability-resource-panel capability-skills-panel"
            >
              <header class="capability-resource-panel__header">
                <div>
                  <p class="capability-resource-panel__eyebrow">
                    <Icon name="sparkle-highlight" size={15} />
                    <span>{t("capabilities.skills.eyebrow")}</span>
                  </p>
                  <h2 id="capabilities-skills-title">
                    {t("capabilities.tab.skills")}
                  </h2>
                  <p class="capability-resource-panel__description">
                    {t("capabilities.skills.description")}
                  </p>
                </div>
              </header>
              <SkillManagementPanel
                agentBridge={props.agentBridge}
                variant="capabilities"
              />
            </section>
          </Match>
          <Match when={activeTab() === "context"}>
            <ContextManagementPanel agentBridge={props.agentBridge} />
          </Match>
          <Match when={activeTab() === "analysis"}>
            <CapabilityAnalysisPanel agentBridge={props.agentBridge} />
          </Match>
        </Switch>
      </section>
    </main>
  );
}
