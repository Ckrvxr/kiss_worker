import { For, Show, createSignal, onCleanup, onMount } from "solid-js";
import type { SkillCatalog, SkillScope } from "@kiss-worker/protocol";

import type { AgentClient } from "../../../client/agent-contract";
import { useI18n } from "../../../i18n/i18n";

export type SkillManagementPanelProps = {
  agentBridge?: AgentClient;
  onFeedback?: (message: string) => void;
  variant?: "settings" | "capabilities";
};

function scopeLabel(scope: SkillScope, translate: (key: string) => string) {
  return translate(
    scope === "user"
      ? "settings.skills.userShort"
      : "settings.skills.applicationShort",
  );
}

export function SkillManagementPanel(props: SkillManagementPanelProps) {
  const { t } = useI18n();
  const [catalog, setCatalog] = createSignal<SkillCatalog>();
  const [loading, setLoading] = createSignal(true);
  const [pendingIds, setPendingIds] = createSignal<Set<string>>(new Set());

  const reportError = (message: string) => {
    props.onFeedback?.(message);
  };

  onMount(() => {
    const bridge = props.agentBridge;
    if (!bridge?.getSkillCatalog) {
      setLoading(false);
      reportError(t("settings.skills.unavailable"));
      return;
    }

    const unsubscribe = bridge.subscribeSkillCatalog?.((nextCatalog) => {
      setCatalog(nextCatalog);
    });
    void bridge
      .getSkillCatalog()
      .then((nextCatalog) => setCatalog(nextCatalog))
      .catch(() => reportError(t("settings.skills.loadFailed")))
      .finally(() => setLoading(false));
    onCleanup(() => unsubscribe?.());
  });

  const openDirectory = (scope: SkillScope) => {
    const bridge = props.agentBridge;
    const method =
      scope === "user"
        ? bridge?.openUserSkillsDirectory
        : bridge?.openApplicationSkillsDirectory;
    if (!bridge || !method) {
      reportError(t("settings.skills.directoryUnavailable"));
      return;
    }
    void Promise.resolve(method.call(bridge)).catch(() =>
      reportError(t("settings.skills.directoryFailed")),
    );
  };

  const updateSkill = (skillId: string, enabled: boolean) => {
    const bridge = props.agentBridge;
    if (!bridge?.setSkillEnabled) {
      reportError(t("settings.skills.unavailable"));
      return;
    }
    setPendingIds((current) => new Set(current).add(skillId));
    void bridge
      .setSkillEnabled({ skillId, enabled })
      .then((nextCatalog) => {
        setCatalog(nextCatalog);
        const skillName = catalog()
          ?.groups.flatMap((group) => group.skills)
          .find((skill) => skill.id === skillId)?.name;
        props.onFeedback?.(
          t("settings.feedbackChanged", {
            label: skillName ?? skillId,
            value: enabled ? t("settings.enabled") : t("settings.disabled"),
          }),
        );
      })
      .catch(() => reportError(t("settings.skills.updateFailed")))
      .finally(() =>
        setPendingIds((current) => {
          const next = new Set(current);
          next.delete(skillId);
          return next;
        }),
      );
  };

  return (
    <Show
      when={catalog()}
      fallback={
        <Show
          when={loading()}
          fallback={
            <p class="settings-skills__message">
              {t("settings.skills.unavailable")}
            </p>
          }
        >
          <p class="settings-skills__message">{t("settings.skills.loading")}</p>
        </Show>
      }
    >
      {(loadedCatalog) => (
        <div
          class={`settings-skills ${props.variant === "capabilities" ? "capabilities-skills" : ""}`}
        >
          <For each={loadedCatalog().groups}>
            {(group) => (
              <section
                aria-labelledby={`settings-skills-${group.scope}`}
                class="settings-skills__group"
              >
                <header class="settings-skills__group-header">
                  <div>
                    <h3 id={`settings-skills-${group.scope}`}>
                      {t(
                        group.scope === "user"
                          ? "settings.skills.userTitle"
                          : "settings.skills.applicationTitle",
                      )}
                    </h3>
                    <p>{group.rootPath}</p>
                  </div>
                  <button
                    aria-label={t("settings.skills.openDirectoryLabel", {
                      scope: scopeLabel(group.scope, t),
                    })}
                    class="settings-action"
                    type="button"
                    onClick={() => openDirectory(group.scope)}
                  >
                    {t("settings.skills.openDirectory")}
                  </button>
                </header>
                <Show
                  when={group.skills.length > 0}
                  fallback={
                    <p class="settings-skills__empty">
                      {t("settings.skills.empty")}
                    </p>
                  }
                >
                  <div class="settings-skills__list">
                    <For each={group.skills}>
                      {(skill) => (
                        <div class="settings-skill-row">
                          <div class="settings-skill-row__copy">
                            <strong>{skill.name}</strong>
                            <span>{skill.description}</span>
                          </div>
                          <label class="settings-toggle">
                            <span class="sr-only">
                              {t("settings.skills.toggleLabel", {
                                name: skill.name,
                              })}
                            </span>
                            <input
                              aria-label={t("settings.skills.toggleLabel", {
                                name: skill.name,
                              })}
                              checked={skill.enabled}
                              disabled={pendingIds().has(skill.id)}
                              type="checkbox"
                              onChange={(event) =>
                                updateSkill(
                                  skill.id,
                                  event.currentTarget.checked,
                                )
                              }
                            />
                            <span
                              aria-hidden="true"
                              class="settings-toggle__track"
                            />
                          </label>
                        </div>
                      )}
                    </For>
                  </div>
                </Show>
              </section>
            )}
          </For>
        </div>
      )}
    </Show>
  );
}
