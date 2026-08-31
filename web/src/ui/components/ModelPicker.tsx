import { For, Show, createMemo, createSignal } from "solid-js";
import type {
  AgentModel,
  AgentProvider,
  ThinkingLevel,
} from "../../client/agent-contract";
import { useI18n } from "../../i18n/i18n";
import { Icon } from "./Icon";

export type ModelPickerProps = {
  models?: AgentModel[];
  providers?: AgentProvider[];
  selectedModel?: AgentModel;
  thinkingLevel?: ThinkingLevel;
  onModelChange?: (model: AgentModel) => void;
  onThinkingChange?: (level: ThinkingLevel) => void;
  disabled?: boolean;
};

export function ModelPicker(props: ModelPickerProps) {
  const { t } = useI18n();
  const [modelMenuOpen, setModelMenuOpen] = createSignal(false);
  const [thinkingMenuOpen, setThinkingMenuOpen] = createSignal(false);
  const [query, setQuery] = createSignal("");
  const models = () => props.models ?? [];
  const providers = () => props.providers ?? [];
  const selectedModel = () => props.selectedModel;
  const filteredModels = () => {
    const normalized = query().trim().toLowerCase();
    if (!normalized) return models();
    return models().filter((model) =>
      `${model.providerId ?? model.provider} ${model.id} ${model.name} ${model.alias}`
        .toLowerCase()
        .includes(normalized),
    );
  };
  const modelName = (model: AgentModel) =>
    model.alias || model.name || model.id;
  const modelProvider = (model: AgentModel) =>
    providers().find(
      (provider) => provider.id === (model.providerId ?? model.provider),
    )?.name ??
    model.providerId ??
    model.provider;
  const modelOptionLabel = (model: AgentModel) =>
    `${modelProvider(model)}/${modelName(model)}`;
  const modelLabel = () => {
    const model = selectedModel();
    return model ? modelName(model) : t("model.noAvailable");
  };
  const thinkingLevel = () => {
    const model = selectedModel();
    if (!model?.reasoning) return "off";
    return props.thinkingLevel ?? model.defaultThinking ?? "medium";
  };
  const thinkingLevels = () => selectedModel()?.thinkingLevels ?? [];
  const thinkingIndex = createMemo(() => {
    const index = thinkingLevels().indexOf(thinkingLevel());
    return Math.max(index, 0);
  });
  const thinkingProgress = () => {
    const lastIndex = thinkingLevels().length - 1;
    return lastIndex > 0 ? (thinkingIndex() / lastIndex) * 100 : 0;
  };
  const chooseModel = (model: AgentModel) => {
    props.onModelChange?.(model);
    setModelMenuOpen(false);
    setThinkingMenuOpen(false);
    setQuery("");
  };

  return (
    <>
      <div class="model-picker">
        <button
          aria-expanded={modelMenuOpen()}
          aria-haspopup="dialog"
          aria-label={t("model.select")}
          class="model-picker__trigger"
          disabled={props.disabled}
          title={modelLabel()}
          type="button"
          onClick={() => {
            setThinkingMenuOpen(false);
            setModelMenuOpen((open) => !open);
          }}
        >
          <Icon name="at" size={15} />
          <span>{modelLabel()}</span>
        </button>
        <Show when={modelMenuOpen()}>
          <div
            aria-label={t("model.list")}
            class="model-picker__popover"
            role="dialog"
          >
            <div class="model-picker__search">
              <Icon name="search" size={15} />
              <input
                aria-label={t("model.search")}
                placeholder={t("model.search")}
                type="search"
                value={query()}
                onInput={(event) => setQuery(event.currentTarget.value)}
              />
            </div>
            <Show
              when={filteredModels().length > 0}
              fallback={
                <p class="model-picker__empty">{t("model.noAvailable")}</p>
              }
            >
              <div class="model-picker__options">
                <For each={filteredModels()}>
                  {(model) => (
                    <button
                      aria-pressed={
                        selectedModel()?.id === model.id &&
                        (selectedModel()?.providerId ??
                          selectedModel()?.provider) ===
                          (model.providerId ?? model.provider)
                      }
                      class="model-picker__option"
                      type="button"
                      onClick={() => chooseModel(model)}
                    >
                      <span>
                        <strong>{modelOptionLabel(model)}</strong>
                      </span>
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
            aria-haspopup="dialog"
            aria-label={t("model.thinkingLevel")}
            class="model-picker__trigger model-picker__trigger--thinking"
            disabled={props.disabled}
            title={thinkingLevel()}
            type="button"
            onClick={() => {
              setModelMenuOpen(false);
              setThinkingMenuOpen((open) => !open);
            }}
          >
            <Icon name="brand-walmart" size={15} />
            <span>{thinkingLevel()}</span>
          </button>
          <Show when={thinkingMenuOpen()}>
            <div
              aria-label={t("model.thinkingLevel")}
              class="model-picker__popover"
              role="dialog"
            >
              <div class="model-picker__thinking-panel">
                <div class="model-picker__thinking-heading">
                  <h3>{t("model.thinkingLevel")}</h3>
                  <strong>{t(`model.thinking.${thinkingLevel()}`)}</strong>
                </div>
                <div
                  class="model-picker__thinking-slider"
                  style={`--thinking-progress: ${thinkingProgress()}%`}
                >
                  <div aria-hidden="true" class="model-picker__thinking-steps">
                    <For each={thinkingLevels()}>
                      {(_, index) => (
                        <span
                          class="model-picker__thinking-step"
                          data-active={index() <= thinkingIndex()}
                        />
                      )}
                    </For>
                  </div>
                  <input
                    aria-label={t("model.thinkingLevel")}
                    aria-valuetext={t(`model.thinking.${thinkingLevel()}`)}
                    disabled={props.disabled || thinkingLevels().length < 2}
                    max={Math.max(thinkingLevels().length - 1, 0)}
                    min="0"
                    step="1"
                    type="range"
                    value={thinkingIndex()}
                    onInput={(event) => {
                      const level =
                        thinkingLevels()[Number(event.currentTarget.value)];
                      if (level) props.onThinkingChange?.(level);
                    }}
                  />
                </div>
              </div>
            </div>
          </Show>
        </div>
      </Show>
    </>
  );
}
