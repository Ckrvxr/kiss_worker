import { For, Show, createSignal } from "solid-js";
import type { AgentModel, ThinkingLevel } from "../../bridge/agent-contract";
import { useI18n } from "../../i18n/i18n";
import { Icon } from "./Icon";

export type ModelPickerProps = {
  models?: AgentModel[];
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
  const modelLabel = () =>
    selectedModel()?.alias || selectedModel()?.name || t("model.noAvailable");
  const thinkingLabel = () =>
    t(
      `model.thinking.${props.thinkingLevel ?? "medium"}`,
      undefined,
      t("model.thinking"),
    );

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
          aria-label={t("model.select")}
          class="model-picker__trigger"
          disabled={props.disabled}
          title={selectedModel()?.id ?? t("model.noAvailable")}
          type="button"
          onClick={() => setModelMenuOpen((open) => !open)}
        >
          <Icon name="spark" size={15} />
          <span>{modelLabel()}</span>
          <Icon name="chevron-down" size={13} />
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
                        <strong>{model.alias || model.name}</strong>
                        <small>
                          {model.name} · {model.providerId ?? model.provider} ·{" "}
                          {model.id}
                        </small>
                      </span>
                      <Show when={model.reasoning}>
                        <em>{t("model.thinking")}</em>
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
            aria-label={t("model.thinkingLevel")}
            class="model-picker__trigger model-picker__trigger--thinking"
            disabled={props.disabled}
            title={t("model.thinkingLevel")}
            type="button"
            onClick={() => setThinkingMenuOpen((open) => !open)}
          >
            <span>{t("model.thinkingPrefix", { level: thinkingLabel() })}</span>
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
                    {t(`model.thinking.${level}`)}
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
