import { For, Show, createMemo, createSignal } from "solid-js";
import type {
  AgentModel,
  AgentModelConfigInput,
  AgentModelInput,
  ThinkingLevel,
} from "../../../bridge/agent-contract";
import { useI18n } from "../../../i18n/i18n";

export type ModelConfigDialogProps = {
  model?: AgentModel;
  providerId: string;
  onClose: () => void;
  onSave: (input: AgentModelConfigInput) => void;
};

const thinkingLevels: ThinkingLevel[] = [
  "off",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
];

const inputOptions: AgentModelInput[] = ["text", "image", "video"];

export function ModelConfigDialog(props: ModelConfigDialogProps) {
  const { t } = useI18n();
  const model = () => props.model;
  const [modelId, setModelId] = createSignal(model()?.id ?? "");
  const [alias, setAlias] = createSignal(model()?.alias ?? "");
  const [contextWindow, setContextWindow] = createSignal(
    String(model()?.contextWindow ?? 128000),
  );
  const [maxTokens, setMaxTokens] = createSignal(
    String(model()?.maxTokens ?? 16384),
  );
  const [input, setInput] = createSignal<AgentModelInput[]>(
    model()?.input ?? ["text"],
  );
  const [reasoning, setReasoning] = createSignal(model()?.reasoning ?? false);
  const [selectedThinkingLevels, setSelectedThinkingLevels] = createSignal<
    ThinkingLevel[]
  >(model()?.thinkingLevels ?? ["off", "low", "medium", "high"]);
  const [defaultThinking, setDefaultThinking] = createSignal<ThinkingLevel>(
    model()?.defaultThinking ?? "off",
  );
  const [error, setError] = createSignal<string>();
  const enabledThinkingLevels = createMemo(() =>
    selectedThinkingLevels().filter((level) => thinkingLevels.includes(level)),
  );

  const toggleInput = (value: AgentModelInput) => {
    setInput((current) => {
      if (current.includes(value)) {
        return current.length === 1
          ? current
          : current.filter((item) => item !== value);
      }
      return [...current, value];
    });
  };

  const toggleThinkingLevel = (value: ThinkingLevel) => {
    setSelectedThinkingLevels((current) => {
      if (current.includes(value)) {
        const next = current.filter((item) => item !== value);
        return next.length > 0 ? next : ["off"];
      }
      return [...current, value];
    });
  };

  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    const parsedContext = Number(contextWindow());
    const parsedMaxTokens = Number(maxTokens());
    if (
      !modelId().trim() ||
      !Number.isInteger(parsedContext) ||
      parsedContext <= 0
    ) {
      setError(t("modelDialog.validationModel"));
      return;
    }
    if (!Number.isInteger(parsedMaxTokens) || parsedMaxTokens <= 0) {
      setError(t("modelDialog.validationTokens"));
      return;
    }
    const levels = reasoning() ? enabledThinkingLevels() : [];
    const nextDefault = levels.includes(defaultThinking())
      ? defaultThinking()
      : (levels[0] ?? "off");
    props.onSave({
      providerId: model()?.providerId ?? model()?.provider ?? props.providerId,
      modelId: modelId().trim(),
      alias: alias().trim(),
      contextWindow: parsedContext,
      maxTokens: parsedMaxTokens,
      input: input(),
      reasoning: reasoning(),
      thinkingLevels: levels,
      defaultThinking: nextDefault,
      enabled: model()?.enabled ?? true,
    });
  };

  return (
    <div class="settings-modal-backdrop" role="presentation">
      <section
        aria-labelledby="model-config-dialog-title"
        aria-modal="true"
        class="settings-modal"
        role="dialog"
      >
        <div class="settings-modal__header">
          <div>
            <p class="settings-detail__eyebrow">{t("modelDialog.eyebrow")}</p>
            <h3 id="model-config-dialog-title">
              {model() ? t("modelDialog.editTitle") : t("modelDialog.addTitle")}
            </h3>
          </div>
          <button
            aria-label={t("modelDialog.close")}
            class="settings-modal__close"
            type="button"
            onClick={props.onClose}
          >
            ×
          </button>
        </div>
        <form class="settings-modal__form" onSubmit={submit}>
          <label class="settings-field settings-field--wide">
            <span>{t("modelDialog.id")}</span>
            <input
              aria-label={t("modelDialog.id")}
              disabled={Boolean(model())}
              required
              value={modelId()}
              onInput={(event) => setModelId(event.currentTarget.value)}
            />
          </label>
          <label class="settings-field settings-field--wide">
            <span>{t("modelDialog.alias")}</span>
            <input
              aria-label={t("modelDialog.alias")}
              placeholder={t("modelDialog.aliasPlaceholder")}
              value={alias()}
              onInput={(event) => setAlias(event.currentTarget.value)}
            />
          </label>
          <div class="settings-modal__grid">
            <label class="settings-field">
              <span>{t("modelDialog.contextWindow")}</span>
              <input
                aria-label={t("modelDialog.contextWindow")}
                inputMode="numeric"
                min="1"
                type="number"
                value={contextWindow()}
                onInput={(event) => setContextWindow(event.currentTarget.value)}
              />
            </label>
            <label class="settings-field">
              <span>{t("modelDialog.maxTokens")}</span>
              <input
                aria-label={t("modelDialog.maxTokens")}
                inputMode="numeric"
                min="1"
                type="number"
                value={maxTokens()}
                onInput={(event) => setMaxTokens(event.currentTarget.value)}
              />
            </label>
          </div>
          <fieldset class="settings-fieldset">
            <legend>{t("modelDialog.inputType")}</legend>
            <div class="settings-chip-list">
              <For each={inputOptions}>
                {(option) => (
                  <label class="settings-chip">
                    <input
                      checked={input().includes(option)}
                      type="checkbox"
                      onChange={() => toggleInput(option)}
                    />
                    <span>{t(`common.${option}`)}</span>
                  </label>
                )}
              </For>
            </div>
          </fieldset>
          <fieldset class="settings-fieldset">
            <legend>{t("modelDialog.outputType")}</legend>
            <span class="settings-chip settings-chip--readonly">
              ✓ {t("common.text")}
            </span>
          </fieldset>
          <fieldset class="settings-fieldset">
            <legend>{t("modelDialog.thinkingAbility")}</legend>
            <label class="settings-checkbox-row">
              <input
                checked={reasoning()}
                type="checkbox"
                onChange={(event) => setReasoning(event.currentTarget.checked)}
              />
              <span>{t("modelDialog.supportThinking")}</span>
            </label>
            <Show when={reasoning()}>
              <div class="settings-chip-list">
                <For each={thinkingLevels}>
                  {(level) => (
                    <label class="settings-chip">
                      <input
                        checked={selectedThinkingLevels().includes(level)}
                        type="checkbox"
                        onChange={() => toggleThinkingLevel(level)}
                      />
                      <span>{t(`model.thinking.${level}`)}</span>
                    </label>
                  )}
                </For>
              </div>
              <label class="settings-field settings-field--small">
                <span>{t("modelDialog.defaultThinking")}</span>
                <select
                  value={defaultThinking()}
                  onChange={(event) =>
                    setDefaultThinking(
                      event.currentTarget.value as ThinkingLevel,
                    )
                  }
                >
                  <For each={enabledThinkingLevels()}>
                    {(level) => (
                      <option value={level}>
                        {t(`model.thinking.${level}`)}
                      </option>
                    )}
                  </For>
                </select>
              </label>
            </Show>
          </fieldset>
          <Show when={error()}>
            {(message) => (
              <p class="settings-form-error" role="alert">
                {message()}
              </p>
            )}
          </Show>
          <div class="settings-modal__footer">
            <button
              class="settings-button settings-button--secondary"
              type="button"
              onClick={props.onClose}
            >
              {t("common.cancel")}
            </button>
            <button
              class="settings-button settings-button--primary"
              type="submit"
            >
              {t("common.save")}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
