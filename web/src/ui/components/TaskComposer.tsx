import { Show } from "solid-js";
import { ComposerToolbar } from "./ComposerToolbar";
import {
  useTaskComposer,
  type ComposerSubmission,
  type FolderPicker,
  type TaskComposerProps,
} from "./use-task-composer";
import { Icon } from "./Icon";

export type {
  ComposerSubmission,
  FolderPicker,
  TaskComposerProps,
} from "./use-task-composer";

export function TaskComposer(props: TaskComposerProps) {
  const composer = useTaskComposer(props);

  return (
    <form
      aria-label={composer.formLabel()}
      class="task-composer"
      data-disabled={props.disabled ? "true" : "false"}
      onSubmit={composer.submit}
    >
      <Show when={composer.showFolderPicker() && !props.picker}>
        <label class="sr-only" for="folder-input">
          Open project folder
        </label>
        <input
          id="folder-input"
          ref={composer.setFolderInput}
          aria-label="Open project folder"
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
        Task prompt
      </label>
      <textarea
        id="task-prompt"
        aria-label="Task prompt"
        class="task-composer__input"
        placeholder={
          props.placeholder ?? "告诉我你想完成什么，我会和你一起开始"
        }
        ref={composer.setPromptInput}
        rows="3"
        value={composer.prompt()}
        disabled={props.disabled}
        onInput={composer.handlePromptInput}
      />

      <div class="task-composer__footer">
        <div aria-live="polite" class="composer-hints">
          <span class="composer-hint">
            <strong class="composer-hint__label">提示</strong>
            <kbd>@</kbd> 添加上下文
            <span class="composer-hint__separator">·</span>
            <kbd>/</kbd> 选择能力
          </span>
          <Show when={composer.contextFiles().length > 0}>
            <span class="composer-selection">
              已添加上下文：{composer.contextFiles().length} 个文件
            </span>
          </Show>
        </div>
      </div>
    </form>
  );
}
