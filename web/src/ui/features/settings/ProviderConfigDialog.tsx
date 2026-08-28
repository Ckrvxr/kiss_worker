import { createSignal } from "solid-js";
import type {
  AgentProvider,
  AgentProviderConfigInput,
  ModelApiFormat,
} from "../../../bridge/agent-contract";

export type ProviderConfigDialogProps = {
  provider?: AgentProvider;
  onClose: () => void;
  onSave: (input: AgentProviderConfigInput) => void;
};

const apiFormats: { id: ModelApiFormat; label: string; path: string }[] = [
  {
    id: "anthropic-messages",
    label: "Anthropic Messages",
    path: "/v1/messages",
  },
  {
    id: "openai-completions",
    label: "Chat Completions",
    path: "/chat/completions",
  },
  {
    id: "openai-responses",
    label: "Responses",
    path: "/responses",
  },
];

function defaultHeader(format: ModelApiFormat) {
  return format === "anthropic-messages" ? "x-api-key" : "Authorization";
}

export function ProviderConfigDialog(props: ProviderConfigDialogProps) {
  const provider = () => props.provider;
  const [providerId, setProviderId] = createSignal(provider()?.id ?? "");
  const [name, setName] = createSignal(provider()?.name ?? "");
  const [baseUrl, setBaseUrl] = createSignal(provider()?.config?.baseUrl ?? "");
  const [modelsUrl, setModelsUrl] = createSignal(
    provider()?.config?.modelsUrl ?? "",
  );
  const [apiFormat, setApiFormat] = createSignal<ModelApiFormat>(
    provider()?.config?.apiFormat ?? "openai-completions",
  );
  const [authHeaderName, setAuthHeaderName] = createSignal(
    provider()?.config?.authHeaderName ?? "Authorization",
  );
  const [error, setError] = createSignal<string>();

  const changeFormat = (value: ModelApiFormat) => {
    const previousDefault = defaultHeader(apiFormat());
    setApiFormat(value);
    if (!authHeaderName() || authHeaderName() === previousDefault) {
      setAuthHeaderName(defaultHeader(value));
    }
  };

  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    if (!name().trim() || !baseUrl().trim()) {
      setError("请填写供应商名称和基础地址。");
      return;
    }
    props.onSave({
      providerId: providerId().trim() || undefined,
      name: name().trim(),
      baseUrl: baseUrl().trim(),
      modelsUrl: modelsUrl().trim() || undefined,
      apiFormat: apiFormat(),
      authHeaderName: authHeaderName().trim() || defaultHeader(apiFormat()),
    });
  };

  return (
    <div class="settings-modal-backdrop" role="presentation">
      <section
        aria-labelledby="provider-config-dialog-title"
        aria-modal="true"
        class="settings-modal settings-modal--provider"
        role="dialog"
      >
        <div class="settings-modal__header">
          <div>
            <p class="settings-detail__eyebrow">CUSTOM PROVIDER</p>
            <h3 id="provider-config-dialog-title">
              {provider() ? "编辑自定义供应商" : "添加自定义供应商"}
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
            <span>供应商名称</span>
            <input
              aria-label="供应商名称"
              required
              value={name()}
              onInput={(event) => setName(event.currentTarget.value)}
            />
          </label>
          <label class="settings-field settings-field--wide">
            <span>供应商 ID</span>
            <input
              aria-label="供应商 ID"
              disabled={Boolean(provider())}
              placeholder="自动生成，例如 my-provider"
              value={providerId()}
              onInput={(event) => setProviderId(event.currentTarget.value)}
            />
          </label>
          <label class="settings-field settings-field--wide">
            <span>基础地址</span>
            <input
              aria-label="基础地址"
              placeholder="https://api.example.com/v1"
              required
              type="url"
              value={baseUrl()}
              onInput={(event) => setBaseUrl(event.currentTarget.value)}
            />
          </label>
          <label class="settings-field settings-field--wide">
            <span>模型列表地址</span>
            <input
              aria-label="模型列表地址"
              placeholder="留空则使用基础地址 + /models"
              type="url"
              value={modelsUrl()}
              onInput={(event) => setModelsUrl(event.currentTarget.value)}
            />
          </label>
          <label class="settings-field settings-field--wide">
            <span>API 格式</span>
            <select
              aria-label="API 格式"
              value={apiFormat()}
              onChange={(event) =>
                changeFormat(event.currentTarget.value as ModelApiFormat)
              }
            >
              {apiFormats.map((format) => (
                <option value={format.id}>
                  {format.label} · {format.path}
                </option>
              ))}
            </select>
          </label>
          <label class="settings-field settings-field--wide">
            <span>认证请求头名称</span>
            <input
              aria-label="认证请求头名称"
              placeholder={defaultHeader(apiFormat())}
              value={authHeaderName()}
              onInput={(event) => setAuthHeaderName(event.currentTarget.value)}
            />
            <small>
              API Key 会作为该请求头发送；Authorization 自动使用 Bearer 前缀。
            </small>
          </label>
          {error() && (
            <p class="settings-form-error" role="alert">
              {error()}
            </p>
          )}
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
