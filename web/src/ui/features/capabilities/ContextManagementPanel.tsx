import { For, Show, createEffect, createSignal } from "solid-js";
import type {
  ContextPromptModule,
  ContextPromptModuleId,
  ContextSnapshot,
} from "@kiss-worker/protocol";

import type { AgentClient } from "../../../client/agent-contract";
import { useI18n } from "../../../i18n/i18n";
import { Icon } from "../../components/Icon";

export type ContextManagementPanelProps = {
  agentBridge?: AgentClient;
};

type SavingTarget = "agents" | "all" | ContextPromptModuleId | null;

const editableModuleIds = new Set<ContextPromptModuleId>([
  "custom-base",
  "identity",
  "documentation",
  "append",
]);

function moduleTitleKey(moduleId: ContextPromptModuleId): string {
  return `capabilities.context.module.${moduleId}.title`;
}

function moduleDescriptionKey(moduleId: ContextPromptModuleId): string {
  return `capabilities.context.module.${moduleId}.description`;
}

function moduleLabel(moduleId: ContextPromptModuleId): string {
  return `capabilities.context.module.${moduleId}.contentLabel`;
}

function statusKey(status: ContextPromptModule["status"]): string {
  return `capabilities.context.status.${status}`;
}

function draftValue(
  drafts: Record<string, string>,
  module: ContextPromptModule,
): string {
  return drafts[module.id] ?? module.customContent ?? module.defaultContent;
}

export function ContextManagementPanel(props: ContextManagementPanelProps) {
  const { t } = useI18n();
  const [snapshot, setSnapshot] = createSignal<ContextSnapshot>();
  const [drafts, setDrafts] = createSignal<Record<string, string>>({});
  const [loading, setLoading] = createSignal(true);
  const [saving, setSaving] = createSignal<SavingTarget>(null);
  const [feedback, setFeedback] = createSignal<{
    message: string;
    tone: "success" | "error";
  }>();
  let requestVersion = 0;

  const applySnapshot = (nextSnapshot: ContextSnapshot) => {
    const nextDrafts: Record<string, string> = {
      agents: nextSnapshot.agentsFile.content,
    };
    for (const module of nextSnapshot.promptAssembly.modules) {
      if (editableModuleIds.has(module.id)) {
        nextDrafts[module.id] = module.customContent ?? module.defaultContent;
      }
    }
    setSnapshot(nextSnapshot);
    setDrafts(nextDrafts);
  };

  const loadContext = () => {
    const bridge = props.agentBridge;
    const version = ++requestVersion;
    setSnapshot(undefined);
    setDrafts({});
    setFeedback(undefined);
    if (!bridge?.getContextSnapshot) {
      setLoading(false);
      return;
    }
    setLoading(true);
    void bridge
      .getContextSnapshot()
      .then((nextSnapshot) => {
        if (version === requestVersion) applySnapshot(nextSnapshot);
      })
      .catch(() => {
        if (version === requestVersion) {
          setFeedback({
            message: t("capabilities.context.loadFailed"),
            tone: "error",
          });
        }
      })
      .finally(() => {
        if (version === requestVersion) setLoading(false);
      });
  };

  createEffect(loadContext);

  const setError = (message = t("capabilities.context.saveFailed")) =>
    setFeedback({ message, tone: "error" });

  const saveAgents = () => {
    const bridge = props.agentBridge;
    if (!bridge?.saveAgentsFile) {
      setError(t("capabilities.context.unavailable"));
      return;
    }
    setSaving("agents");
    void bridge
      .saveAgentsFile({ content: drafts().agents ?? "" })
      .then((nextSnapshot) => {
        applySnapshot(nextSnapshot);
        setFeedback({
          message: t("capabilities.context.savedAgents"),
          tone: "success",
        });
      })
      .catch(() => setError())
      .finally(() => setSaving(null));
  };

  const saveModule = (moduleId: ContextPromptModuleId) => {
    const bridge = props.agentBridge;
    if (!bridge?.savePromptModule) {
      setError(t("capabilities.context.unavailable"));
      return;
    }
    setSaving(moduleId);
    void bridge
      .savePromptModule({ moduleId, content: drafts()[moduleId] ?? "" })
      .then((nextSnapshot) => {
        applySnapshot(nextSnapshot);
        setFeedback({
          message: t("capabilities.context.savedModule"),
          tone: "success",
        });
      })
      .catch(() => setError())
      .finally(() => setSaving(null));
  };

  const restoreModule = (moduleId: ContextPromptModuleId) => {
    const bridge = props.agentBridge;
    if (!bridge?.restorePromptModule) {
      setError(t("capabilities.context.unavailable"));
      return;
    }
    setSaving(moduleId);
    void bridge
      .restorePromptModule(moduleId)
      .then((nextSnapshot) => {
        applySnapshot(nextSnapshot);
        setFeedback({
          message: t("capabilities.context.restoredModule"),
          tone: "success",
        });
      })
      .catch(() => setError())
      .finally(() => setSaving(null));
  };

  const restoreAll = () => {
    const bridge = props.agentBridge;
    if (!bridge?.restoreAllPromptModules) {
      setError(t("capabilities.context.unavailable"));
      return;
    }
    setSaving("all");
    void bridge
      .restoreAllPromptModules()
      .then((nextSnapshot) => {
        applySnapshot(nextSnapshot);
        setFeedback({
          message: t("capabilities.context.restoredAll"),
          tone: "success",
        });
      })
      .catch(() => setError())
      .finally(() => setSaving(null));
  };

  const isModuleDirty = (module: ContextPromptModule) =>
    draftValue(drafts(), module) !==
    (module.customContent ?? module.defaultContent);

  return (
    <section
      aria-labelledby="capabilities-context-title"
      class="capability-resource-panel context-management-panel"
    >
      <header class="capability-resource-panel__header context-management__header">
        <div>
          <p class="capability-resource-panel__eyebrow">
            <Icon name="folder-search" size={15} />
            <span>{t("capabilities.context.eyebrow")}</span>
          </p>
          <h2 id="capabilities-context-title">
            {t("capabilities.context.title")}
          </h2>
          <p class="capability-resource-panel__description">
            {t("capabilities.context.description")}
          </p>
        </div>
        <button
          class="settings-action settings-action--muted"
          type="button"
          disabled={saving() !== null}
          onClick={restoreAll}
        >
          <Icon name="refresh" size={15} />
          {saving() === "all"
            ? t("capabilities.context.restoring")
            : t("capabilities.context.restoreAll")}
        </button>
      </header>

      <Show
        when={snapshot()}
        fallback={
          <p class="context-management__message" role="status">
            {loading()
              ? t("capabilities.context.loading")
              : t("capabilities.context.unavailable")}
          </p>
        }
      >
        {(loadedSnapshot) => (
          <>
            <div class="context-management__modebar">
              <div>
                <span class="context-management__mode-label">
                  {t("capabilities.context.modeLabel")}
                </span>
                <strong>
                  {loadedSnapshot().promptAssembly.mode === "custom"
                    ? t("capabilities.context.modeCustom")
                    : t("capabilities.context.modeDefault")}
                </strong>
              </div>
              <code>{loadedSnapshot().agentsFile.path}</code>
            </div>

            <h3 class="context-management__assembly-title">
              {t("capabilities.context.assemblyTitle")}
            </h3>

            <div
              aria-label={t("capabilities.context.assemblyLabel")}
              class="context-management__assembly"
            >
              <For each={loadedSnapshot().promptAssembly.modules}>
                {(module) => (
                  <>
                    <article
                      class="context-management__module"
                      classList={{
                        "context-management__module--inactive": !module.active,
                        "context-management__module--editable": module.editable,
                      }}
                      data-module-id={module.id}
                    >
                      <header class="context-management__module-header">
                        <div class="context-management__module-index">
                          {module.id === "custom-base"
                            ? "BASE"
                            : String(module.order).padStart(2, "0")}
                        </div>
                        <div class="context-management__module-heading">
                          <h3>
                            {module.id === "custom-base"
                              ? t(moduleTitleKey(module.id))
                              : `${module.order} / ${t(moduleTitleKey(module.id))}`}
                          </h3>
                          <p>{t(moduleDescriptionKey(module.id))}</p>
                        </div>
                        <span class="context-management__module-status">
                          {t(statusKey(module.status))}
                        </span>
                      </header>

                      <Show
                        when={module.active || module.id === "custom-base"}
                        fallback={
                          <p class="context-management__module-notice">
                            {t("capabilities.context.replaced")}
                          </p>
                        }
                      >
                        <Show when={!module.active}>
                          <p class="context-management__module-notice">
                            {t("capabilities.context.replaced")}
                          </p>
                        </Show>
                        <Show
                          when={module.editable}
                          fallback={
                            <pre
                              aria-label={moduleLabel(module.id)}
                              class="context-management__module-preview"
                            >
                              {module.content ||
                                t("capabilities.context.emptyGenerated")}
                            </pre>
                          }
                        >
                          <label
                            class="context-management__field-label"
                            for={`context-module-${module.id}`}
                          >
                            {t(moduleLabel(module.id))}
                          </label>
                          <textarea
                            id={`context-module-${module.id}`}
                            aria-label={t(moduleLabel(module.id))}
                            value={draftValue(drafts(), module)}
                            rows={module.id === "custom-base" ? 8 : 6}
                            disabled={saving() !== null}
                            onInput={(event) =>
                              setDrafts((current) => ({
                                ...current,
                                [module.id]: event.currentTarget.value,
                              }))
                            }
                            onChange={(event) =>
                              setDrafts((current) => ({
                                ...current,
                                [module.id]: event.currentTarget.value,
                              }))
                            }
                          />
                        </Show>

                        <Show when={module.id === "project-context"}>
                          <form
                            class="context-management__source-editor"
                            onSubmit={(event) => {
                              event.preventDefault();
                              saveAgents();
                            }}
                          >
                            <label
                              class="context-management__field-label"
                              for="context-agents-editor"
                            >
                              {t("capabilities.context.agentsLabel")}
                            </label>
                            <textarea
                              id="context-agents-editor"
                              aria-label={t("capabilities.context.agentsLabel")}
                              value={drafts().agents ?? ""}
                              rows={8}
                              disabled={saving() !== null}
                              onInput={(event) =>
                                setDrafts((current) => ({
                                  ...current,
                                  agents: event.currentTarget.value,
                                }))
                              }
                              onChange={(event) =>
                                setDrafts((current) => ({
                                  ...current,
                                  agents: event.currentTarget.value,
                                }))
                              }
                            />
                            <div class="context-management__module-actions">
                              <span>{loadedSnapshot().agentsFile.path}</span>
                              <button
                                class="settings-action"
                                type="submit"
                                disabled={
                                  saving() !== null ||
                                  drafts().agents ===
                                    loadedSnapshot().agentsFile.content
                                }
                              >
                                {t("capabilities.context.saveAgents")}
                              </button>
                            </div>
                          </form>
                        </Show>

                        <Show
                          when={
                            module.editable && module.id !== "project-context"
                          }
                        >
                          <div class="context-management__module-actions">
                            <span>
                              {module.generated
                                ? t("capabilities.context.generatedSource")
                                : t("capabilities.context.editableSource")}
                            </span>
                            <div>
                              <button
                                class="settings-action settings-action--muted"
                                type="button"
                                disabled={saving() !== null}
                                onClick={() => restoreModule(module.id)}
                              >
                                {t("capabilities.context.restoreModuleFor", {
                                  module: t(moduleTitleKey(module.id)),
                                })}
                              </button>
                              <button
                                class="settings-action"
                                type="button"
                                disabled={
                                  saving() !== null || !isModuleDirty(module)
                                }
                                onClick={() => saveModule(module.id)}
                              >
                                {saving() === module.id
                                  ? t("capabilities.context.saving")
                                  : t("capabilities.context.saveModuleFor", {
                                      module: t(moduleTitleKey(module.id)),
                                    })}
                              </button>
                            </div>
                          </div>
                        </Show>
                      </Show>
                    </article>
                    <Show when={module.order < 8}>
                      <div
                        class="context-management__connector"
                        aria-hidden="true"
                      >
                        <Icon name="chevron-down" size={16} />
                      </div>
                    </Show>
                  </>
                )}
              </For>
            </div>
          </>
        )}
      </Show>

      <Show when={feedback()}>
        {(message) => (
          <p
            aria-live="polite"
            class="capability-resource-panel__feedback"
            classList={{
              "context-management__feedback--error": message().tone === "error",
            }}
            role="status"
          >
            {message().message}
          </p>
        )}
      </Show>
    </section>
  );
}
