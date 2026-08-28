import { For, Show } from "solid-js";
import { Icon } from "./Icon";
import { ComposerTools, type Capability } from "./ComposerTools";
import { ModelPicker } from "./ModelPicker";
import type { AgentModel, ThinkingLevel } from "../../bridge/agent-contract";

export type ComposerToolbarProps = {
  showFolderPicker: boolean;
  folderPath: string | null;
  folderName: (path: string | null) => string;
  folderWasPicked: boolean;
  isPicking: boolean;
  selectedCapabilities: Capability[];
  contextFileCount: number;
  isToolsOpen: boolean;
  toolQuery: string;
  setToolMenu: (element: HTMLDivElement) => void;
  onChooseFolder: () => void;
  onRemoveCapability: (capabilityId: string) => void;
  onToggleTools: () => void;
  onAddContext: () => void;
  onChooseCapability: (capability: Capability) => void;
  onCloseTools: () => void;
  onQueryChange: (query: string) => void;
  disabled?: boolean;
  models?: AgentModel[];
  selectedModel?: AgentModel;
  thinkingLevel?: ThinkingLevel;
  onModelChange?: (model: AgentModel) => void;
  onThinkingChange?: (level: ThinkingLevel) => void;
};

export function ComposerToolbar(props: ComposerToolbarProps) {
  return (
    <>
      <Show
        when={props.showFolderPicker}
        fallback={
          <span
            class="folder-picker folder-picker--static"
            title={
              props.folderWasPicked
                ? (props.folderPath ?? "No project folder selected")
                : "选择文件夹"
            }
          >
            <span class="folder-picker__icon">
              <Icon name="folder" size={19} />
            </span>
            <span class="folder-picker__name">
              {props.folderWasPicked
                ? props.folderName(props.folderPath)
                : "选择文件夹"}
            </span>
          </span>
        }
      >
        <button
          aria-label={
            props.folderPath && props.folderWasPicked
              ? `Selected project folder: ${props.folderName(props.folderPath)}`
              : "Open project folder"
          }
          class="folder-picker"
          disabled={props.disabled || props.isPicking}
          title={
            props.folderWasPicked
              ? (props.folderPath ?? "Open project folder")
              : "选择文件夹"
          }
          type="button"
          onClick={props.onChooseFolder}
        >
          <span class="folder-picker__icon">
            <Icon name="folder" size={19} />
          </span>
          <span class="folder-picker__name">
            {props.folderWasPicked
              ? props.folderName(props.folderPath)
              : "选择文件夹"}
          </span>
          <Icon class="folder-picker__chevron" name="chevron-down" size={16} />
        </button>
      </Show>

      <ModelPicker
        disabled={props.disabled}
        models={props.models}
        onModelChange={props.onModelChange}
        onThinkingChange={props.onThinkingChange}
        selectedModel={props.selectedModel}
        thinkingLevel={props.thinkingLevel}
      />

      <For each={props.selectedCapabilities}>
        {(capability) => (
          <span class="selected-capability">
            <Icon
              class="selected-capability__icon"
              name={capability.icon}
              size={15}
            />
            <span class="selected-capability__label">{capability.label}</span>
            <button
              aria-label={`Remove capability: ${capability.label}`}
              class="selected-capability__remove"
              disabled={props.disabled}
              title={`Remove ${capability.label}`}
              type="button"
              onClick={() => props.onRemoveCapability(capability.id)}
            >
              <Icon name="close" size={12} />
            </button>
          </span>
        )}
      </For>

      <div class="tool-menu" ref={props.setToolMenu}>
        <button
          aria-controls="composer-tools-menu"
          aria-expanded={props.isToolsOpen}
          aria-haspopup="dialog"
          aria-label={
            props.isToolsOpen ? "Close composer tools" : "Open composer tools"
          }
          class="tool-trigger"
          disabled={props.disabled}
          title="Add context or choose capability"
          type="button"
          onClick={props.onToggleTools}
        >
          <Icon name="plus" size={19} />
          <Show when={props.contextFileCount > 0}>
            <span class="tool-trigger__dot" />
          </Show>
        </button>
        <ComposerTools
          contextFileCount={props.contextFileCount}
          isOpen={props.isToolsOpen}
          query={props.toolQuery}
          selectedCapabilities={props.selectedCapabilities}
          onAddContext={props.onAddContext}
          onChooseCapability={props.onChooseCapability}
          onEscape={props.onCloseTools}
          onQueryChange={props.onQueryChange}
        />
      </div>

      <Show
        when={
          props.showFolderPicker && props.folderPath && props.folderWasPicked
        }
      >
        <span class="folder-picker__path">{props.folderPath}</span>
      </Show>
    </>
  );
}
