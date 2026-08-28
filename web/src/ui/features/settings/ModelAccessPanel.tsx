import { For, Show, createMemo, createSignal, onMount } from "solid-js";
import type {
  AgentBridge,
  AgentModel,
  AgentModelCatalog,
  AgentProvider,
} from "../../../bridge/agent-contract";
import { ModelConfigDialog } from "./ModelConfigDialog";
import { ProviderConfigDialog } from "./ProviderConfigDialog";

export type ModelAccessPanelProps = {
  agentBridge?: AgentBridge;
  onCatalogChange?: (catalog: AgentModelCatalog) => void;
};

const emptyCatalog: AgentModelCatalog = {
  providers: [],
  models: [],
  availableModels: [],
};

function providerStatus(provider: AgentProvider): string {
  if (provider.status === "ready") return "已连接";
  if (provider.status === "error") return "检查失败";
  if (provider.status === "disabled") return "已关闭";
  return provider.credentialType ? "凭据待检查" : "未配置";
}

function apiFormatLabel(value?: string): string {
  if (value === "anthropic-messages")
    return "Anthropic Messages · /v1/messages";
  if (value === "openai-responses") return "Responses · /responses";
  if (value === "openai-completions")
    return "Chat Completions · /chat/completions";
  return value || "Pi SDK 原生格式";
}

function modelAvailability(model: AgentModel): string {
  if (model.availability === "not_found") return "远端已不存在，已保留";
  if (model.availability === "unauthenticated") return "完成认证后可用";
  return model.source === "manual" ? "手动添加" : "已接入";
}

export function ModelAccessPanel(props: ModelAccessPanelProps) {
  const [catalog, setCatalog] = createSignal<AgentModelCatalog>(emptyCatalog);
  const [selectedProviderId, setSelectedProviderId] = createSignal<string>();
  const [providerQuery, setProviderQuery] = createSignal("");
  const [modelQuery, setModelQuery] = createSignal("");
  const [showDisabled, setShowDisabled] = createSignal(false);
  const [apiKey, setApiKey] = createSignal("");
  const [busy, setBusy] = createSignal(false);
  const [feedback, setFeedback] = createSignal<string>();
  const [providerDialogOpen, setProviderDialogOpen] = createSignal(false);
  const [modelDialogOpen, setModelDialogOpen] = createSignal(false);
  const [editingProvider, setEditingProvider] = createSignal<AgentProvider>();
  const [editingModel, setEditingModel] = createSignal<AgentModel>();

  const selectedProvider = createMemo(() =>
    catalog().providers.find(
      (provider) => provider.id === selectedProviderId(),
    ),
  );
  const filteredProviders = createMemo(() => {
    const normalized = providerQuery().trim().toLowerCase();
    return normalized
      ? catalog().providers.filter((provider) =>
          `${provider.name} ${provider.id} ${provider.alias}`
            .toLowerCase()
            .includes(normalized),
        )
      : catalog().providers;
  });
  const selectedModels = createMemo(() => {
    const normalized = modelQuery().trim().toLowerCase();
    return catalog()
      .models.filter((model) => model.provider === selectedProviderId())
      .filter((model) => showDisabled() || model.enabled)
      .filter(
        (model) =>
          !normalized ||
          `${model.name} ${model.alias} ${model.id}`
            .toLowerCase()
            .includes(normalized),
      )
      .sort((left, right) => Number(right.enabled) - Number(left.enabled));
  });
  const selectedProviderModels = createMemo(() =>
    catalog().models.filter((model) => model.provider === selectedProviderId()),
  );

  const applyCatalog = (next: AgentModelCatalog) => {
    setCatalog(next);
    props.onCatalogChange?.(next);
    if (
      !selectedProviderId() ||
      !next.providers.some((provider) => provider.id === selectedProviderId())
    ) {
      setSelectedProviderId(next.providers[0]?.id);
    }
  };

  const reload = async (providerId?: string, message?: string) => {
    if (!props.agentBridge?.getModelCatalog) {
      setFeedback("请在 Kiss Worker 的 Qt 宿主中使用模型接入功能。");
      return;
    }
    setBusy(true);
    setFeedback(undefined);
    try {
      applyCatalog(await props.agentBridge.getModelCatalog(providerId));
      if (message) setFeedback(message);
    } catch (error: unknown) {
      setFeedback(
        error instanceof Error ? error.message : "Pi 模型目录不可用，可重试。",
      );
    } finally {
      setBusy(false);
    }
  };

  const selectProvider = (provider: AgentProvider) => {
    if (provider.id === selectedProviderId()) return;
    setSelectedProviderId(provider.id);
    setModelQuery("");
    void reload(provider.id, `${provider.name}：目录已刷新`);
  };

  const saveApiKey = async () => {
    const provider = selectedProvider();
    if (!provider || !apiKey() || !props.agentBridge?.setProviderApiKey) return;
    setBusy(true);
    try {
      applyCatalog(
        await props.agentBridge.setProviderApiKey({
          providerId: provider.id,
          apiKey: apiKey(),
        }),
      );
      setApiKey("");
      setFeedback(`${provider.name}：API Key 已写入 Pi 私有凭据。`);
    } catch (error: unknown) {
      setFeedback(error instanceof Error ? error.message : "API Key 保存失败");
    } finally {
      setBusy(false);
    }
  };

  const login = async () => {
    const provider = selectedProvider();
    if (!provider || !props.agentBridge?.loginProvider) return;
    setBusy(true);
    setFeedback("正在调用 Pi OAuth 登录；如需验证码，会弹出 Pi 输入窗口。");
    try {
      applyCatalog(await props.agentBridge.loginProvider(provider.id));
      setFeedback(`${provider.name}：OAuth 已完成。`);
    } catch (error: unknown) {
      setFeedback(error instanceof Error ? error.message : "OAuth 登录失败");
    } finally {
      setBusy(false);
    }
  };

  const logout = async () => {
    const provider = selectedProvider();
    if (!provider || !props.agentBridge?.logoutProvider) return;
    setBusy(true);
    try {
      applyCatalog(await props.agentBridge.logoutProvider(provider.id));
      setFeedback(`${provider.name}：Pi 凭据已移除。`);
    } catch (error: unknown) {
      setFeedback(error instanceof Error ? error.message : "凭据移除失败");
    } finally {
      setBusy(false);
    }
  };

  const toggleProvider = async (provider: AgentProvider) => {
    if (!props.agentBridge?.setProviderEnabled) return;
    setBusy(true);
    try {
      applyCatalog(
        await props.agentBridge.setProviderEnabled({
          providerId: provider.id,
          enabled: !provider.enabled,
        }),
      );
    } catch (error: unknown) {
      setFeedback(
        error instanceof Error ? error.message : "供应商状态更新失败",
      );
    } finally {
      setBusy(false);
    }
  };

  const toggleModel = async (model: AgentModel) => {
    if (!props.agentBridge?.setModelEnabled) return;
    setBusy(true);
    try {
      applyCatalog(
        await props.agentBridge.setModelEnabled({
          providerId: model.provider,
          modelId: model.id,
          enabled: !model.enabled,
        }),
      );
    } catch (error: unknown) {
      setFeedback(error instanceof Error ? error.message : "模型状态更新失败");
    } finally {
      setBusy(false);
    }
  };

  const saveProvider = async (
    input: Parameters<NonNullable<AgentBridge["saveCustomProvider"]>>[0],
  ) => {
    if (!props.agentBridge?.saveCustomProvider) return;
    setBusy(true);
    try {
      const next = await props.agentBridge.saveCustomProvider(input);
      applyCatalog(next);
      setProviderDialogOpen(false);
      setEditingProvider(undefined);
      const saved = next.providers.find(
        (provider) => provider.name === input.name,
      );
      if (saved) setSelectedProviderId(saved.id);
      setFeedback(`${input.name}：供应商已保存，目录已自动刷新。`);
    } catch (error: unknown) {
      setFeedback(error instanceof Error ? error.message : "供应商保存失败");
    } finally {
      setBusy(false);
    }
  };

  const deleteProvider = async () => {
    const provider = selectedProvider();
    if (
      !provider ||
      provider.isBuiltin ||
      !props.agentBridge?.deleteCustomProvider
    )
      return;
    if (!window.confirm(`确定删除“${provider.name}”及其凭据和模型吗？`)) return;
    setBusy(true);
    try {
      applyCatalog(await props.agentBridge.deleteCustomProvider(provider.id));
      setFeedback(`${provider.name}：已删除。`);
    } catch (error: unknown) {
      setFeedback(error instanceof Error ? error.message : "供应商删除失败");
    } finally {
      setBusy(false);
    }
  };

  const saveModel = async (
    input: Parameters<NonNullable<AgentBridge["saveModel"]>>[0],
  ) => {
    if (!props.agentBridge?.saveModel) return;
    setBusy(true);
    try {
      applyCatalog(
        await props.agentBridge.saveModel({
          ...input,
          providerId: selectedProviderId() ?? input.providerId,
        }),
      );
      setModelDialogOpen(false);
      setEditingModel(undefined);
      setFeedback(`${input.modelId}：模型配置已保存。`);
    } catch (error: unknown) {
      setFeedback(error instanceof Error ? error.message : "模型配置保存失败");
    } finally {
      setBusy(false);
    }
  };

  onMount(() => void reload());

  return (
    <section aria-label="Pi 模型接入" class="model-access">
      <div class="model-access__intro">
        <div>
          <p class="settings-detail__eyebrow">PI MODEL ACCESS</p>
          <h2>模型接入</h2>
          <p>
            使用系统 Pi SDK
            管理供应商、模型目录和思考能力。页面只展示当前选中的一层配置。
          </p>
        </div>
        <button
          class="settings-action"
          disabled={busy()}
          type="button"
          onClick={() => void reload(undefined, "Pi 模型目录已刷新")}
        >
          {busy() ? "刷新中…" : "刷新目录"}
        </button>
      </div>

      <div class="model-access__toolbar">
        <label class="model-access__search">
          <span class="sr-only">搜索 Pi 供应商</span>
          <input
            aria-label="搜索 Pi 供应商"
            placeholder="搜索供应商"
            type="search"
            value={providerQuery()}
            onInput={(event) => setProviderQuery(event.currentTarget.value)}
          />
        </label>
        <button
          class="settings-action settings-action--muted"
          type="button"
          onClick={() => {
            setEditingProvider(undefined);
            setProviderDialogOpen(true);
          }}
        >
          ＋ 添加供应商
        </button>
      </div>

      <div class="model-access__layout">
        <aside class="model-access__providers" aria-label="Pi 供应商列表">
          <Show
            when={filteredProviders().some((provider) => provider.isBuiltin)}
          >
            <p class="model-access__group-label">Pi 内置供应商</p>
            <For
              each={filteredProviders().filter(
                (provider) => provider.isBuiltin,
              )}
            >
              {(provider) => (
                <div
                  class={`model-access__provider ${selectedProviderId() === provider.id ? "is-selected" : ""}`}
                >
                  <button
                    aria-current={
                      selectedProviderId() === provider.id ? "true" : undefined
                    }
                    type="button"
                    onClick={() => selectProvider(provider)}
                  >
                    <span>
                      <strong>{provider.alias || provider.name}</strong>
                      <small>
                        {provider.name !== provider.alias
                          ? provider.id
                          : `${provider.id} · ${provider.modelCount} 个模型`}
                      </small>
                    </span>
                    <em
                      class={`model-access__status model-access__status--${provider.status}`}
                    >
                      {providerStatus(provider)}
                    </em>
                  </button>
                  <label class="settings-toggle settings-toggle--compact">
                    <span class="sr-only">启用 {provider.name}</span>
                    <input
                      checked={provider.enabled}
                      disabled={busy()}
                      type="checkbox"
                      onChange={() => void toggleProvider(provider)}
                    />
                    <span aria-hidden="true" class="settings-toggle__track" />
                  </label>
                </div>
              )}
            </For>
          </Show>
          <Show
            when={filteredProviders().some((provider) => !provider.isBuiltin)}
          >
            <p class="model-access__group-label">自定义供应商</p>
            <For
              each={filteredProviders().filter(
                (provider) => !provider.isBuiltin,
              )}
            >
              {(provider) => (
                <div
                  class={`model-access__provider ${selectedProviderId() === provider.id ? "is-selected" : ""}`}
                >
                  <button
                    aria-current={
                      selectedProviderId() === provider.id ? "true" : undefined
                    }
                    type="button"
                    onClick={() => selectProvider(provider)}
                  >
                    <span>
                      <strong>{provider.alias || provider.name}</strong>
                      <small>{provider.id}</small>
                    </span>
                    <em
                      class={`model-access__status model-access__status--${provider.status}`}
                    >
                      {providerStatus(provider)}
                    </em>
                  </button>
                  <label class="settings-toggle settings-toggle--compact">
                    <span class="sr-only">启用 {provider.name}</span>
                    <input
                      checked={provider.enabled}
                      disabled={busy()}
                      type="checkbox"
                      onChange={() => void toggleProvider(provider)}
                    />
                    <span aria-hidden="true" class="settings-toggle__track" />
                  </label>
                </div>
              )}
            </For>
          </Show>
          <Show when={filteredProviders().length === 0}>
            <p class="model-access__empty">没有匹配的 Pi 供应商。</p>
          </Show>
        </aside>

        <Show
          when={selectedProvider()}
          fallback={<p class="model-access__empty">正在读取 Pi 供应商目录…</p>}
        >
          {(provider) => (
            <div class="model-access__detail">
              <div class="model-access__detail-heading">
                <div>
                  <p class="settings-detail__eyebrow">
                    {provider().isBuiltin ? "PI PROVIDER" : "CUSTOM PROVIDER"}
                  </p>
                  <h3>{provider().alias || provider().name}</h3>
                  <p>
                    {provider().name} · {provider().id} ·{" "}
                    {provider().enabledModelCount}/{provider().modelCount}{" "}
                    个模型已启用
                  </p>
                </div>
                <div class="model-access__detail-actions">
                  <span
                    class={`model-access__status model-access__status--${provider().status}`}
                  >
                    {providerStatus(provider())}
                  </span>
                  <Show when={!provider().isBuiltin}>
                    <button
                      aria-label="编辑供应商"
                      class="settings-icon-button"
                      type="button"
                      onClick={() => {
                        setEditingProvider(provider());
                        setProviderDialogOpen(true);
                      }}
                    >
                      编辑
                    </button>
                    <button
                      aria-label="删除供应商"
                      class="settings-icon-button settings-icon-button--danger"
                      disabled={busy()}
                      type="button"
                      onClick={() => void deleteProvider()}
                    >
                      删除
                    </button>
                  </Show>
                </div>
              </div>

              <Show when={provider().config}>
                {(config) => (
                  <div class="model-access__provider-summary">
                    <span>{apiFormatLabel(config().apiFormat)}</span>
                    <span>{config().baseUrl}</span>
                    <span>模型目录：{config().modelsUrl}</span>
                    <button
                      class="settings-action settings-action--link"
                      type="button"
                      onClick={() => {
                        setEditingProvider(provider());
                        setProviderDialogOpen(true);
                      }}
                    >
                      修改连接设置
                    </button>
                  </div>
                )}
              </Show>

              <Show when={provider().auth.apiKey}>
                <div class="model-access__auth-row">
                  <div>
                    <strong>API Key</strong>
                    <span>
                      由 Pi 写入私有 auth.json；页面不会回显或保存 Key。
                    </span>
                  </div>
                  <div class="model-access__auth-control">
                    <input
                      aria-label={`${provider().name} API Key`}
                      autocomplete="off"
                      placeholder="粘贴 API Key"
                      type="password"
                      value={apiKey()}
                      onInput={(event) => setApiKey(event.currentTarget.value)}
                    />
                    <button
                      class="settings-action"
                      disabled={busy() || !apiKey()}
                      type="button"
                      onClick={() => void saveApiKey()}
                    >
                      保存
                    </button>
                  </div>
                </div>
              </Show>

              <div class="model-access__actions">
                <Show when={provider().auth.oauth}>
                  <button
                    class="settings-action"
                    disabled={busy()}
                    type="button"
                    onClick={() => void login()}
                  >
                    用 Pi OAuth 登录
                  </button>
                </Show>
                <button
                  class="settings-action settings-action--muted"
                  disabled={busy() || !provider().credentialType}
                  type="button"
                  onClick={() => void logout()}
                >
                  移除 Pi 凭据
                </button>
                <button
                  class="settings-action settings-action--muted"
                  disabled={busy()}
                  type="button"
                  onClick={() =>
                    void reload(provider().id, `${provider().name}：目录已刷新`)
                  }
                >
                  刷新此供应商
                </button>
              </div>

              <div class="model-access__models">
                <div class="model-access__models-heading">
                  <div>
                    <h4>模型列表</h4>
                    <p>
                      {selectedProviderModels().length} 个已知模型 ·
                      默认只显示已启用模型
                    </p>
                  </div>
                  <div class="model-access__model-tools">
                    <label class="model-access__search model-access__search--model">
                      <span class="sr-only">搜索模型</span>
                      <input
                        aria-label="搜索模型"
                        placeholder="搜索模型"
                        type="search"
                        value={modelQuery()}
                        onInput={(event) =>
                          setModelQuery(event.currentTarget.value)
                        }
                      />
                    </label>
                    <label class="settings-check-label">
                      <input
                        checked={showDisabled()}
                        type="checkbox"
                        onChange={(event) =>
                          setShowDisabled(event.currentTarget.checked)
                        }
                      />
                      显示已关闭
                    </label>
                  </div>
                </div>
                <div class="model-access__model-list">
                  <For each={selectedModels()}>
                    {(model) => (
                      <div
                        class={`model-access__model-row ${model.enabled ? "" : "is-disabled"}`}
                      >
                        <label class="settings-toggle settings-toggle--model">
                          <span class="sr-only">
                            启用 {model.alias || model.name}
                          </span>
                          <input
                            checked={model.enabled}
                            disabled={busy()}
                            type="checkbox"
                            onChange={() => void toggleModel(model)}
                          />
                          <span
                            aria-hidden="true"
                            class="settings-toggle__track"
                          />
                        </label>
                        <div class="model-access__model-copy">
                          <strong>{model.alias || model.name}</strong>
                          <small>
                            {model.alias ? `${model.name} · ` : ""}
                            {model.id}
                          </small>
                          <div class="model-access__badges">
                            <span>
                              {model.contextWindow.toLocaleString()} 上下文
                            </span>
                            <span>{model.maxTokens.toLocaleString()} 输出</span>
                            <span>{model.input.join(" / ")}</span>
                            <Show when={model.reasoning}>
                              <span>
                                思考 ·{" "}
                                {model.thinkingLevels
                                  .filter((level) => level !== "off")
                                  .join(" / ")}
                              </span>
                            </Show>
                            <Show when={model.availability !== "available"}>
                              <span class="is-warning">
                                {modelAvailability(model)}
                              </span>
                            </Show>
                          </div>
                        </div>
                        <button
                          aria-label={`编辑 ${model.alias || model.name}`}
                          class="settings-icon-button"
                          type="button"
                          onClick={() => {
                            setEditingModel(model);
                            setModelDialogOpen(true);
                          }}
                        >
                          编辑
                        </button>
                      </div>
                    )}
                  </For>
                  <Show when={selectedModels().length === 0}>
                    <p class="model-access__empty">
                      没有符合条件的模型。可以手动添加，或打开“显示已关闭”。
                    </p>
                  </Show>
                </div>
                <button
                  class="settings-action settings-action--muted model-access__add-model"
                  type="button"
                  onClick={() => {
                    setEditingModel(undefined);
                    setModelDialogOpen(true);
                  }}
                >
                  ＋ 添加模型
                </button>
              </div>

              <Show when={provider().refreshError}>
                <p class="settings-form-error" role="alert">
                  自动刷新失败：{provider().refreshError}
                  。旧目录仍保留，可以继续编辑或重试。
                </p>
              </Show>
            </div>
          )}
        </Show>
      </div>

      <Show when={feedback()}>
        {(message) => (
          <p aria-live="polite" class="settings-detail__feedback" role="status">
            {message()}
          </p>
        )}
      </Show>
      <Show when={providerDialogOpen()}>
        <ProviderConfigDialog
          provider={editingProvider()}
          onClose={() => {
            setProviderDialogOpen(false);
            setEditingProvider(undefined);
          }}
          onSave={(input) => void saveProvider(input)}
        />
      </Show>
      <Show when={modelDialogOpen() && selectedProviderId()}>
        <ModelConfigDialog
          model={editingModel()}
          providerId={selectedProviderId()!}
          onClose={() => {
            setModelDialogOpen(false);
            setEditingModel(undefined);
          }}
          onSave={(input) => void saveModel(input)}
        />
      </Show>
    </section>
  );
}
