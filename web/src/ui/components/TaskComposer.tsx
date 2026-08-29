import { Show, createSignal } from "solid-js";
import { ComposerToolbar } from "./ComposerToolbar";
import {
  useTaskComposer,
  type ComposerSubmission,
  type FolderPicker,
  type TaskComposerProps,
} from "./use-task-composer";
import { Icon } from "./Icon";
import { useI18n } from "../../i18n/i18n";

export type {
  ComposerSubmission,
  FolderPicker,
  TaskComposerProps,
} from "./use-task-composer";

export function TaskComposer(props: TaskComposerProps) {
  const { t } = useI18n();
  const composer = useTaskComposer(props);
  const [collapsed, setCollapsed] = createSignal(false);

  return (
    <div
      class="task-composer-shell"
      data-collapsed={collapsed() ? "true" : "false"}
    >
      <form
        aria-hidden={collapsed() ? "true" : undefined}
        aria-label={composer.formLabel()}
        class="task-composer"
        data-disabled={props.disabled ? "true" : "false"}
        inert={collapsed() ? true : undefined}
        onSubmit={composer.submit}
      >
        <Show when={props.collapsible}>
          <button
            aria-label={t("composer.collapse")}
            class="task-composer__collapse"
            title={t("composer.collapse")}
            type="button"
            onClick={() => setCollapsed(true)}
          >
            <Icon name="chevron-down" size={18} />
          </button>
        </Show>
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
              onModelChange={props.onModelChange}
              onThinkingChange={props.onThinkingChange}
              selectedModel={props.selectedModel}
              thinkingLevel={props.thinkingLevel}
            />
          </div>

          <button
            aria-label={composer.submitLabel()}
            class="send-button"
            disabled={props.disabled || !composer.canSubmit()}
            title={composer.submitLabel()}
            type="submit"
          >
            <Icon name="arrow-up" size={21} />
          </button>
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

      <Show when={props.collapsible && collapsed()}>
        <button
          aria-label={t("composer.expand")}
          class="task-composer__expand"
          title={t("composer.expand")}
          type="button"
          onClick={() => setCollapsed(false)}
        >
          <Icon name="expand" size={24} />
        </button>
      </Show>
    </div>
  );
}
