import { For, Show, createSignal } from "solid-js";
import type { AgentModel, ThinkingLevel } from "../../bridge/agent-contract";
import { Icon } from "./Icon";

export type ModelPickerProps = {
  models?: AgentModel[];
  selectedModel?: AgentModel;
  thinkingLevel?: ThinkingLevel;
  onModelChange?: (model: AgentModel) => void;
  onThinkingChange?: (level: ThinkingLevel) => void;
  disabled?: boolean;
};

const thinkingLabels: Record<ThinkingLevel, string> = {
  off: "关闭",
  minimal: "最低",
  low: "低",
  medium: "中",
  high: "高",
  xhigh: "极高",
  max: "最大",
};

export function ModelPicker(props: ModelPickerProps) {
  const [modelMenuOpen, setModelMenuOpen] = createSignal(false);
  const [thinkingMenuOpen, setThinkingMenuOpen] = createSignal(false);
  const [query, setQuery] = createSignal("");
  const models = () => props.models ?? [];
  const selectedModel = () => props.selectedModel;
  const filteredModels = () => {
    const normalized = query().trim().toLowerCase();
    if (!normalized) return models();
    return models().filter((model) =>
      `${model.provider} ${model.id} ${model.name} ${model.alias}`
        .toLowerCase()
        .includes(normalized),
    );
  };
  const modelLabel = () =>
    selectedModel()?.alias || selectedModel()?.name || "接入模型";
  const thinkingLabel = () =>
    thinkingLabels[props.thinkingLevel ?? "medium"] ?? "思考";

  const chooseModel = (model: AgentModel) => {
    props.onModelChange?.(model);
    setModelMenuOpen(false);
    setQuery("");
    setThinkingMenuOpen(false);
  };

  return (
    <>
      <div class="model-picker">
        <button
          aria-expanded={modelMenuOpen()}
          aria-haspopup="dialog"
          aria-label="选择模型"
          class="model-picker__trigger"
          disabled={props.disabled}
          title={selectedModel()?.id ?? "请先在设置中接入模型"}
          type="button"
          onClick={() => setModelMenuOpen((open) => !open)}
        >
          <Icon name="spark" size={15} />
          <span>{modelLabel()}</span>
          <Icon name="chevron-down" size={13} />
        </button>
        <Show when={modelMenuOpen()}>
          <div
            aria-label="模型列表"
            class="model-picker__popover"
            role="dialog"
          >
            <div class="model-picker__search">
              <Icon name="search" size={15} />
              <input
                aria-label="搜索模型"
                placeholder="搜索模型"
                type="search"
                value={query()}
                onInput={(event) => setQuery(event.currentTarget.value)}
              />
            </div>
            <Show
              when={filteredModels().length > 0}
              fallback={
                <p class="model-picker__empty">请先在设置中接入可用模型</p>
              }
            >
              <div class="model-picker__options">
                <For each={filteredModels()}>
                  {(model) => (
                    <button
                      aria-pressed={
                        selectedModel()?.id === model.id &&
                        selectedModel()?.provider === model.provider
                      }
                      class="model-picker__option"
                      type="button"
                      onClick={() => chooseModel(model)}
                    >
                      <span>
                        <strong>{model.alias || model.name}</strong>
                        <small>
                          {model.name} · {model.provider} · {model.id}
                        </small>
                      </span>
                      <Show when={model.reasoning}>
                        <em>思考</em>
                      </Show>
                    </button>
                  )}
                </For>
              </div>
            </Show>
          </div>
        </Show>
      </div>

      <Show when={selectedModel()?.reasoning}>
        <div class="model-picker model-picker--thinking">
          <button
            aria-expanded={thinkingMenuOpen()}
            aria-haspopup="menu"
            aria-label="选择思考强度"
            class="model-picker__trigger model-picker__trigger--thinking"
            disabled={props.disabled}
            title="思考强度"
            type="button"
            onClick={() => setThinkingMenuOpen((open) => !open)}
          >
            <span>思考·{thinkingLabel()}</span>
            <Icon name="chevron-down" size={13} />
          </button>
          <Show when={thinkingMenuOpen()}>
            <div
              class="model-picker__popover model-picker__popover--thinking"
              role="menu"
            >
              <For each={selectedModel()?.thinkingLevels ?? []}>
                {(level) => (
                  <button
                    aria-checked={props.thinkingLevel === level}
                    class="model-picker__thinking-option"
                    role="menuitemradio"
                    type="button"
                    onClick={() => {
                      props.onThinkingChange?.(level);
                      setThinkingMenuOpen(false);
                    }}
                  >
                    {thinkingLabels[level]}
                    <small>{level}</small>
                  </button>
                )}
              </For>
            </div>
          </Show>
        </div>
      </Show>
    </>
  );
}
