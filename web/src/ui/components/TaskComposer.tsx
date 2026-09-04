import { For, Show, createSignal, onCleanup, onMount } from "solid-js";
import { ComposerToolbar } from "./ComposerToolbar";
import {
  useTaskComposer,
  type ComposerSubmission,
  type FolderPicker,
  type TaskComposerProps,
} from "./use-task-composer";
import { Icon } from "./Icon";
import { Button } from "./primitives";
import { useI18n } from "../../i18n/i18n";

export type {
  ComposerSubmission,
  FolderPicker,
  TaskComposerProps,
} from "./use-task-composer";

export function TaskComposer(props: TaskComposerProps) {
  const { t } = useI18n();
  const composer = useTaskComposer(props);
  const isAbortAction = () =>
    Boolean(props.isRunning && props.onAbort && !composer.canSubmit());
  const actionLabel = () =>
    isAbortAction()
      ? t("conversation.stop")
      : props.isRunning && composer.promptMode() === "interrupt"
        ? t("conversation.interruptAndSend")
        : composer.submitLabel();
  const [collapsed, setCollapsed] = createSignal(false);
  const [expandedHeight, setExpandedHeight] = createSignal<number | null>(null);
  let composerForm: HTMLFormElement | undefined;

  onMount(() => {
    const updateExpandedHeight = () => {
      const height = composerForm?.getBoundingClientRect().height ?? 0;
      if (height > 0) {
        setExpandedHeight(height);
      }
    };

    updateExpandedHeight();
    if (!composerForm || typeof ResizeObserver === "undefined") {
      return;
    }

    const observer = new ResizeObserver(updateExpandedHeight);
    observer.observe(composerForm);
    onCleanup(() => observer.disconnect());
  });

  return (
    <div
      class="task-composer-shell"
      data-collapsed={collapsed() ? "true" : "false"}
      style={`--task-composer-reveal-height: 12px;${
        expandedHeight() === null
          ? ""
          : ` --task-composer-expanded-height: ${expandedHeight()}px;`
      }`}
    >
      <Show when={props.collapsible}>
        <button
          aria-label={
            collapsed() ? t("composer.expand") : t("composer.collapse")
          }
          aria-expanded={!collapsed()}
          class="task-composer__toggle"
          title={collapsed() ? t("composer.expand") : t("composer.collapse")}
          type="button"
          onClick={() => setCollapsed((current) => !current)}
        >
          <Icon name={collapsed() ? "chevron-up" : "chevron-down"} size={18} />
        </button>
      </Show>

      <div class="task-composer-shell__content">
        <form
          aria-hidden={collapsed() ? "true" : undefined}
          aria-label={composer.formLabel()}
          class="task-composer"
          data-disabled={props.disabled && !isAbortAction() ? "true" : "false"}
          inert={collapsed() ? true : undefined}
          ref={(element) => {
            composerForm = element;
          }}
          onSubmit={composer.submit}
        >
          <Show when={composer.showFolderPicker()}>
            <label class="sr-only" for="folder-input">
              {t("composer.openProjectFolder")}
            </label>
            <input
              id="folder-input"
              ref={composer.setFolderInput}
              aria-label={t("composer.openProjectFolder")}
              aria-hidden="true"
              class="sr-only"
              multiple
              tabindex="-1"
              type="file"
              onChange={composer.handleFolderInput}
            />
          </Show>
          <input
            ref={composer.setContextInput}
            aria-hidden="true"
            class="sr-only"
            id="context-input"
            multiple
            tabindex="-1"
            type="file"
            onChange={composer.handleContextInput}
          />

          <div class="task-composer__topline">
            <div class="task-composer__topline-left">
              <ComposerToolbar
                contextFileCount={composer.contextFiles().length}
                folderName={composer.folderName}
                folderPath={composer.folder()}
                folderWasPicked={composer.folderWasPicked()}
                isPicking={composer.isPicking()}
                isToolsOpen={composer.isToolsOpen()}
                selectedCapabilities={composer.selectedCapabilities()}
                setToolMenu={composer.setToolMenu}
                showFolderPicker={composer.showFolderPicker()}
                toolQuery={composer.toolQuery()}
                onAddContext={composer.openContextPicker}
                onChooseCapability={composer.chooseCapability}
                onChooseFolder={composer.chooseFolder}
                onCloseTools={composer.closeTools}
                onQueryChange={composer.setToolQuery}
                onRemoveCapability={composer.removeCapability}
                onToggleTools={composer.toggleTools}
                disabled={props.disabled}
                models={props.models}
                providers={props.providers}
                onModelChange={props.onModelChange}
                onThinkingChange={props.onThinkingChange}
                selectedModel={props.selectedModel}
                thinkingLevel={props.thinkingLevel}
              />
            </div>

            <Show when={props.showPromptModeToggle && props.isRunning}>
              <div
                aria-label={t("composer.promptModeLabel")}
                class="prompt-mode-toggle"
                role="group"
              >
                <button
                  aria-pressed={composer.promptMode() === "queue"}
                  class="prompt-mode-toggle__button"
                  title={t("composer.queueMode")}
                  type="button"
                  onClick={() => composer.setPromptMode("queue")}
                >
                  {t("composer.queueMode")}
                </button>
                <button
                  aria-pressed={composer.promptMode() === "interrupt"}
                  class="prompt-mode-toggle__button"
                  title={t("composer.interruptMode")}
                  type="button"
                  onClick={() => composer.setPromptMode("interrupt")}
                >
                  {t("composer.interruptMode")}
                </button>
              </div>
            </Show>

            <Button
              aria-label={actionLabel()}
              class={`send-button${isAbortAction() ? " send-button--stop" : ""}`}
              disabled={
                isAbortAction()
                  ? false
                  : props.disabled || !composer.canSubmit()
              }
              title={actionLabel()}
              type={isAbortAction() ? "button" : "submit"}
              variant="primary"
              onClick={() => {
                if (isAbortAction()) props.onAbort?.();
              }}
            >
              <Icon name={isAbortAction() ? "square" : "arrow-up"} size={21} />
            </Button>
          </div>

          <label class="sr-only" for="task-prompt">
            {t("composer.taskPrompt")}
          </label>
          <textarea
            id="task-prompt"
            aria-label={t("composer.taskPrompt")}
            class="task-composer__input"
            placeholder={props.placeholder ?? t("composer.defaultPlaceholder")}
            ref={composer.setPromptInput}
            rows="3"
            value={composer.prompt()}
            disabled={props.disabled}
            onInput={composer.handlePromptInput}
          />

          <Show when={props.suggestions?.length}>
            <div
              aria-label={t("composer.smartSuggestions")}
              class="task-composer__suggestions"
              role="list"
            >
              <For each={props.suggestions ?? []}>
                {(suggestion) => (
                  <button
                    class="task-composer__suggestion"
                    disabled={props.disabled}
                    type="button"
                    onClick={() => composer.applySuggestion(suggestion)}
                  >
                    {suggestion}
                  </button>
                )}
              </For>
            </div>
          </Show>

          <div class="task-composer__footer">
            <div aria-live="polite" class="composer-hints">
              <span class="composer-hint">
                <strong class="composer-hint__label">
                  {t("composer.promptHint")}
                </strong>
                <kbd>@</kbd> {t("composer.addContext")}
                <span class="composer-hint__separator">·</span>
                <kbd>/</kbd> {t("composer.capabilities")}
              </span>
              <Show when={composer.contextFiles().length > 0}>
                <span class="composer-selection">
                  {t("composer.contextAdded", {
                    count: composer.contextFiles().length,
                  })}
                </span>
              </Show>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
