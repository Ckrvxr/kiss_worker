import { For, Show, createMemo, createSignal } from "solid-js";
import type {
  AgentModel,
  AgentModelConfigInput,
  AgentModelInput,
  ThinkingLevel,
} from "../../../bridge/agent-contract";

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

const thinkingLabels: Record<ThinkingLevel, string> = {
  off: "关闭",
  minimal: "最低",
  low: "低",
  medium: "中",
  high: "高",
  xhigh: "极高",
  max: "最大",
};

const inputOptions: { id: AgentModelInput; label: string }[] = [
  { id: "text", label: "文本" },
  { id: "image", label: "图片" },
  { id: "video", label: "视频" },
];

export function ModelConfigDialog(props: ModelConfigDialogProps) {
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
      setError("请填写有效的模型 ID 和上下文窗口。");
      return;
    }
    if (!Number.isInteger(parsedMaxTokens) || parsedMaxTokens <= 0) {
      setError("请填写有效的最大输出 Token。");
      return;
    }
    const levels = reasoning() ? enabledThinkingLevels() : [];
    const nextDefault = levels.includes(defaultThinking())
      ? defaultThinking()
      : (levels[0] ?? "off");
    props.onSave({
      providerId: model()?.provider ?? props.providerId,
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
            <p class="settings-detail__eyebrow">MODEL SETTINGS</p>
            <h3 id="model-config-dialog-title">
              {model() ? "编辑模型配置" : "添加模型"}
            </h3>
          </div>
          <button
            aria-label="关闭"
            class="settings-modal__close"
            type="button"
            onClick={props.onClose}
          >
            ×
          </button>
        </div>
        <form class="settings-modal__form" onSubmit={submit}>
          <label class="settings-field settings-field--wide">
            <span>模型 ID</span>
            <input
              aria-label="模型 ID"
              disabled={Boolean(model())}
              required
              value={modelId()}
              onInput={(event) => setModelId(event.currentTarget.value)}
            />
          </label>
          <label class="settings-field settings-field--wide">
            <span>模型别称</span>
            <input
              aria-label="模型别称"
              placeholder="不填写则显示模型名称"
              value={alias()}
              onInput={(event) => setAlias(event.currentTarget.value)}
            />
          </label>
          <div class="settings-modal__grid">
            <label class="settings-field">
              <span>上下文窗口</span>
              <input
                aria-label="上下文窗口"
                inputMode="numeric"
                min="1"
                type="number"
                value={contextWindow()}
                onInput={(event) => setContextWindow(event.currentTarget.value)}
              />
            </label>
            <label class="settings-field">
              <span>最大输出 Token</span>
              <input
                aria-label="最大输出 Token"
                inputMode="numeric"
                min="1"
                type="number"
                value={maxTokens()}
                onInput={(event) => setMaxTokens(event.currentTarget.value)}
              />
            </label>
          </div>
          <fieldset class="settings-fieldset">
            <legend>输入类型</legend>
            <div class="settings-chip-list">
              <For each={inputOptions}>
                {(option) => (
                  <label class="settings-chip">
                    <input
                      checked={input().includes(option.id)}
                      type="checkbox"
                      onChange={() => toggleInput(option.id)}
                    />
                    <span>{option.label}</span>
                  </label>
                )}
              </For>
            </div>
          </fieldset>
          <fieldset class="settings-fieldset">
            <legend>输出类型</legend>
            <span class="settings-chip settings-chip--locked">✓ 文本</span>
          </fieldset>
          <fieldset class="settings-fieldset">
            <legend>思考能力</legend>
            <label class="settings-checkbox-row">
              <input
                checked={reasoning()}
                type="checkbox"
                onChange={(event) => setReasoning(event.currentTarget.checked)}
              />
              <span>支持思考强度</span>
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
                      <span>{thinkingLabels[level]}</span>
                    </label>
                  )}
                </For>
              </div>
              <label class="settings-field settings-field--small">
                <span>默认思考强度</span>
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
                      <option value={level}>{thinkingLabels[level]}</option>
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
              取消
            </button>
            <button
              class="settings-button settings-button--primary"
              type="submit"
            >
              保存
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
