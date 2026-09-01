import {
  For,
  Show,
  createEffect,
  createSignal,
  onCleanup,
  onMount,
} from "solid-js";
import type {
  AgentModel,
  AgentProvider,
  ThinkingLevel,
} from "../../client/agent-contract";
import { useI18n } from "../../i18n/i18n";
import { Icon } from "./Icon";

const THINKING_LEVEL_ORDER: ThinkingLevel[] = [
  "max",
  "xhigh",
  "high",
  "medium",
  "low",
  "minimal",
  "off",
];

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
  const [expandedModelKeys, setExpandedModelKeys] = createSignal<string[]>([]);
  const [previewThinkingLevel, setPreviewThinkingLevel] =
    createSignal<ThinkingLevel>();
  const [query, setQuery] = createSignal("");
  const models = () => props.models ?? [];
  const providers = () => props.providers ?? [];
  const selectedModel = () => props.selectedModel;
  let modelPicker: HTMLDivElement | undefined;
  const modelKey = (model: AgentModel) =>
    `${model.providerId ?? model.provider}:${model.id}`;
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
  const isSelectedModel = (model: AgentModel) =>
    selectedModel() ? modelKey(selectedModel()!) === modelKey(model) : false;
  const isModelExpanded = (model: AgentModel) =>
    expandedModelKeys().includes(modelKey(model));
  const thinkingLevelsFor = (model: AgentModel) =>
    [...model.thinkingLevels].sort(
      (left, right) =>
        THINKING_LEVEL_ORDER.indexOf(left) -
        THINKING_LEVEL_ORDER.indexOf(right),
    );
  const modelLabel = () => {
    const model = selectedModel();
    if (!model) return t("model.noAvailable");
    return model.reasoning && model.thinkingLevels.length > 0
      ? `${modelName(model)} · ${thinkingLevelLabel()}`
      : modelName(model);
  };
  const thinkingLevel = () => {
    const model = selectedModel();
    if (!model?.reasoning) return "off";
    const preview = previewThinkingLevel();
    return preview && model.thinkingLevels.includes(preview)
      ? preview
      : props.thinkingLevel &&
          model.thinkingLevels.includes(props.thinkingLevel)
        ? props.thinkingLevel
        : (model.defaultThinking ?? model.thinkingLevels[0] ?? "medium");
  };
  const thinkingLevelLabel = () =>
    t(`model.thinking.${thinkingLevel()}`, {}, thinkingLevel());
  const closeModelMenu = () => {
    setModelMenuOpen(false);
    setExpandedModelKeys([]);
    setQuery("");
  };
  const chooseModel = (model: AgentModel) => {
    if (model.reasoning && model.thinkingLevels.length > 0) {
      const key = modelKey(model);
      setExpandedModelKeys((keys) =>
        keys.includes(key)
          ? keys.filter((item) => item !== key)
          : [...keys, key],
      );
      return;
    }
    props.onModelChange?.(model);
    closeModelMenu();
  };
  const chooseThinkingLevel = (model: AgentModel, level: ThinkingLevel) => {
    if (!isSelectedModel(model)) {
      props.onModelChange?.(model);
    }
    setPreviewThinkingLevel(level);
    props.onThinkingChange?.(level);
    closeModelMenu();
  };
  const handleDocumentClick = (event: MouseEvent) => {
    const target = event.target;
    if (!(target instanceof Node)) return;
    const eventPath = event.composedPath();
    const isInside = (element: Node | undefined) =>
      Boolean(
        element && (eventPath.includes(element) || element.contains(target)),
      );
    if (modelMenuOpen() && !isInside(modelPicker)) {
      closeModelMenu();
    }
  };

  const handleDocumentKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Escape") return;
    closeModelMenu();
  };

  createEffect(() => {
    const model = selectedModel();
    const externalLevel = props.thinkingLevel;
    setPreviewThinkingLevel(
      model?.reasoning &&
        externalLevel &&
        model.thinkingLevels.includes(externalLevel)
        ? externalLevel
        : undefined,
    );
  });

  onMount(() => {
    document.addEventListener("click", handleDocumentClick);
    document.addEventListener("keydown", handleDocumentKeyDown);
  });
  onCleanup(() => {
    document.removeEventListener("click", handleDocumentClick);
    document.removeEventListener("keydown", handleDocumentKeyDown);
  });

  return (
    <>
      <div
        class="model-picker"
        ref={(element) => {
          modelPicker = element;
        }}
      >
        <button
          aria-expanded={modelMenuOpen()}
          aria-haspopup="dialog"
          aria-label={t("model.select")}
          class="model-picker__trigger"
          disabled={props.disabled}
          title={modelLabel()}
          type="button"
          onClick={() => {
            if (modelMenuOpen()) {
              closeModelMenu();
              return;
            }
            setExpandedModelKeys([]);
            setModelMenuOpen(true);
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
                  {(model) => {
                    const modelIsExpanded = () => isModelExpanded(model);
                    return (
                      <div
                        class="model-picker__model-group"
                        data-expanded={modelIsExpanded()}
                        data-selected={isSelectedModel(model)}
                      >
                        <button
                          aria-expanded={
                            model.reasoning && model.thinkingLevels.length > 0
                              ? modelIsExpanded()
                              : undefined
                          }
                          aria-haspopup={
                            model.reasoning && model.thinkingLevels.length > 0
                              ? "menu"
                              : undefined
                          }
                          aria-pressed={isSelectedModel(model)}
                          class="model-picker__option"
                          type="button"
                          onClick={() => chooseModel(model)}
                        >
                          <span class="model-picker__option-label">
                            <strong>{modelOptionLabel(model)}</strong>
                          </span>
                          <Show
                            when={
                              model.reasoning && model.thinkingLevels.length > 0
                            }
                          >
                            <Icon
                              name={
                                modelIsExpanded()
                                  ? "chevron-down"
                                  : "chevron-right"
                              }
                              size={14}
                            />
                          </Show>
                        </button>
                        <Show
                          when={
                            model.reasoning && model.thinkingLevels.length > 0
                          }
                        >
                          <div
                            aria-label={`${t("model.thinkingLevel")}：${modelName(model)}`}
                            aria-hidden={!modelIsExpanded()}
                            class="model-picker__thinking-options"
                            data-expanded={modelIsExpanded()}
                            inert={!modelIsExpanded()}
                            role="group"
                          >
                            <div class="model-picker__thinking-options-content">
                              <For each={thinkingLevelsFor(model)}>
                                {(level) => (
                                  <button
                                    aria-pressed={
                                      isSelectedModel(model) &&
                                      thinkingLevel() === level
                                    }
                                    class="model-picker__thinking-option"
                                    type="button"
                                    onClick={() =>
                                      chooseThinkingLevel(model, level)
                                    }
                                  >
                                    <span>{t(`model.thinking.${level}`)}</span>
                                  </button>
                                )}
                              </For>
                            </div>
                          </div>
                        </Show>
                      </div>
                    );
                  }}
                </For>
              </div>
            </Show>
          </div>
        </Show>
      </div>
    </>
  );
}
