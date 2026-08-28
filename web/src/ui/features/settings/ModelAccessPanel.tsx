import { For, Show, createMemo, createSignal, onMount } from "solid-js";
import type {
  AgentBridge,
  AgentModel,
  AgentModelCatalog,
  AgentProvider,
} from "../../../bridge/agent-contract";
import { ModelConfigDialog } from "./ModelConfigDialog";
import { ProviderConfigDialog } from "./ProviderConfigDialog";
import { useI18n, type Translate } from "../../../i18n/i18n";

export type ModelAccessPanelProps = {
  agentBridge?: AgentBridge;
  onCatalogChange?: (catalog: AgentModelCatalog) => void;
};

const emptyCatalog: AgentModelCatalog = {
  providers: [],
  models: [],
  availableModels: [],
};

function providerStatus(provider: AgentProvider, t: Translate): string {
  if (provider.status === "ready") return t("modelAccess.status.ready");
  if (provider.status === "error") return t("modelAccess.status.error");
  if (provider.status === "disabled") return t("modelAccess.status.disabled");
  return provider.credentialType
    ? t("modelAccess.status.credentialCheck")
    : t("modelAccess.status.unconfigured");
}

function apiFormatLabel(value: string | undefined, t: Translate): string {
  if (value === "anthropic-messages")
    return t("modelAccess.apiFormat.anthropic");
  if (value === "openai-responses") return t("modelAccess.apiFormat.responses");
  if (value === "openai-completions")
    return t("modelAccess.apiFormat.completions");
  return value || t("modelAccess.apiFormat.native");
}

function modelAvailability(model: AgentModel, t: Translate): string {
  if (model.availability === "not_found")
    return t("modelAccess.availability.notFound");
  if (model.availability === "unauthenticated")
    return t("modelAccess.availability.unauthenticated");
  return model.source === "manual"
    ? t("modelAccess.availability.manual")
    : t("modelAccess.availability.connected");
}

export function ModelAccessPanel(props: ModelAccessPanelProps) {
  const { t } = useI18n();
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
      setFeedback(t("modelAccess.noHost"));
      return;
    }
    setBusy(true);
    setFeedback(undefined);
    try {
      applyCatalog(await props.agentBridge.getModelCatalog(providerId));
      if (message) setFeedback(message);
    } catch (error: unknown) {
      setFeedback(
        error instanceof Error
          ? t("modelAccess.refreshFailed", { error: error.message })
          : t("modelAccess.catalogUnavailable"),
      );
    } finally {
      setBusy(false);
    }
  };

  const selectProvider = (provider: AgentProvider) => {
    if (provider.id === selectedProviderId()) return;
    setSelectedProviderId(provider.id);
    setModelQuery("");
    void reload(
      provider.id,
      t("modelAccess.providerRefreshed", { name: provider.name }),
    );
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
      setFeedback(t("modelAccess.apiKeySaved", { name: provider.name }));
    } catch (error: unknown) {
      setFeedback(
        error instanceof Error
          ? error.message
          : t("modelAccess.apiKeySaveFailed"),
      );
    } finally {
      setBusy(false);
    }
  };

  const login = async () => {
    const provider = selectedProvider();
    if (!provider || !props.agentBridge?.loginProvider) return;
    setBusy(true);
    setFeedback(t("modelAccess.oauthInProgress"));
    try {
      applyCatalog(await props.agentBridge.loginProvider(provider.id));
      setFeedback(t("modelAccess.oauthCompleted", { name: provider.name }));
    } catch (error: unknown) {
      setFeedback(
        error instanceof Error ? error.message : t("modelAccess.oauthFailed"),
      );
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
      setFeedback(t("modelAccess.credentialsRemoved", { name: provider.name }));
    } catch (error: unknown) {
      setFeedback(
        error instanceof Error
          ? error.message
          : t("modelAccess.credentialsRemoveFailed"),
      );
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
        error instanceof Error
          ? error.message
          : t("modelAccess.providerSaveFailed"),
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
      setFeedback(
        error instanceof Error
          ? error.message
          : t("modelAccess.modelUpdateFailed"),
      );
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
      setFeedback(t("modelAccess.providerSaved", { name: input.name }));
    } catch (error: unknown) {
      setFeedback(
        error instanceof Error
          ? error.message
          : t("modelAccess.providerDeleteFailed"),
      );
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
    if (
      !window.confirm(
        t("modelAccess.confirmDeleteProvider", { name: provider.name }),
      )
    )
      return;
    setBusy(true);
    try {
      applyCatalog(await props.agentBridge.deleteCustomProvider(provider.id));
      setFeedback(t("modelAccess.providerDeleted"));
    } catch (error: unknown) {
      setFeedback(
        error instanceof Error
          ? error.message
          : t("modelAccess.providerUpdateFailed"),
      );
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
      setFeedback(t("modelAccess.modelSaved", { name: input.modelId }));
    } catch (error: unknown) {
      setFeedback(
        error instanceof Error
          ? error.message
          : t("modelAccess.modelSaveFailed"),
      );
    } finally {
      setBusy(false);
    }
  };

  onMount(() => void reload());

  return (
    <section aria-label={t("modelAccess.aria")} class="model-access">
      <div class="model-access__intro">
        <div>
          <p class="settings-detail__eyebrow">{t("modelAccess.eyebrow")}</p>
          <h2>{t("modelAccess.title")}</h2>
          <p>{t("settings.modelSubtitle")}</p>
        </div>
        <button
          class="settings-action"
          disabled={busy()}
          type="button"
          onClick={() =>
            void reload(undefined, t("modelAccess.catalogRefreshed"))
          }
        >
          {busy()
            ? t("modelAccess.catalogRefreshing")
            : t("modelAccess.refreshAll")}
        </button>
      </div>

      <div class="model-access__toolbar">
        <label class="model-access__search">
          <span class="sr-only">{t("modelAccess.searchProviders")}</span>
          <input
            aria-label={t("modelAccess.searchProviders")}
            placeholder={t("modelAccess.searchProviders")}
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
          ＋ {t("modelAccess.addProvider")}
        </button>
      </div>

      <div class="model-access__layout">
        <aside
          class="model-access__providers"
          aria-label={t("modelAccess.providerList")}
        >
          <Show
            when={filteredProviders().some((provider) => provider.isBuiltin)}
          >
            <p class="model-access__group-label">
              {t("modelAccess.builtInProviders")}
            </p>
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
                          : `${provider.id} · ${t(
                              "modelAccess.modelCountShort",
                              {
                                count: provider.modelCount,
                              },
                            )}`}
                      </small>
                    </span>
                    <em
                      class={`model-access__status model-access__status--${provider.status}`}
                    >
                      {providerStatus(provider, t)}
                    </em>
                  </button>
                  <label class="settings-toggle settings-toggle--compact">
                    <span class="sr-only">
                      {t("modelAccess.enableProvider", { name: provider.name })}
                    </span>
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
            <p class="model-access__group-label">
              {t("modelAccess.customProviders")}
            </p>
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
                      {providerStatus(provider, t)}
                    </em>
                  </button>
                  <label class="settings-toggle settings-toggle--compact">
                    <span class="sr-only">
                      {t("modelAccess.enableProvider", { name: provider.name })}
                    </span>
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
            <p class="model-access__empty">
              {t("modelAccess.noMatchingProviders")}
            </p>
          </Show>
        </aside>

        <Show
          when={selectedProvider()}
          fallback={
            <p class="model-access__empty">
              {t("modelAccess.loadingProviders")}
            </p>
          }
        >
          {(provider) => (
            <div class="model-access__detail">
              <div class="model-access__detail-heading">
                <div>
                  <p class="settings-detail__eyebrow">
                    {provider().isBuiltin
                      ? t("modelAccess.builtInProvider")
                      : t("modelAccess.customProvider")}
                  </p>
                  <h3>{provider().alias || provider().name}</h3>
                  <p>
                    {provider().name} · {provider().id} ·{" "}
                    {t("modelAccess.providerModelCount", {
                      enabled: provider().enabledModelCount,
                      total: provider().modelCount,
                    })}
                  </p>
                </div>
                <div class="model-access__detail-actions">
                  <span
                    class={`model-access__status model-access__status--${provider().status}`}
                  >
                    {providerStatus(provider(), t)}
                  </span>
                  <Show when={!provider().isBuiltin}>
                    <button
                      aria-label={t("modelAccess.editProvider")}
                      class="settings-icon-button"
                      type="button"
                      onClick={() => {
                        setEditingProvider(provider());
                        setProviderDialogOpen(true);
                      }}
                    >
                      {t("common.edit")}
                    </button>
                    <button
                      aria-label={t("modelAccess.deleteProvider")}
                      class="settings-icon-button settings-icon-button--danger"
                      disabled={busy()}
                      type="button"
                      onClick={() => void deleteProvider()}
                    >
                      {t("common.delete")}
                    </button>
                  </Show>
                </div>
              </div>

              <Show when={provider().config}>
                {(config) => (
                  <div class="model-access__provider-summary">
                    <span>{apiFormatLabel(config().apiFormat, t)}</span>
                    <span>{config().baseUrl}</span>
                    <span>
                      {t("modelAccess.modelsUrl", { url: config().modelsUrl })}
                    </span>
                    <button
                      class="settings-action settings-action--link"
                      type="button"
                      onClick={() => {
                        setEditingProvider(provider());
                        setProviderDialogOpen(true);
                      }}
                    >
                      {t("common.edit")}
                    </button>
                  </div>
                )}
              </Show>

              <Show when={provider().auth.apiKey}>
                <div class="model-access__auth-row">
                  <div>
                    <strong>{t("modelAccess.apiKey")}</strong>
                    <span>{t("modelAccess.apiKeyDescription")}</span>
                  </div>
                  <div class="model-access__auth-control">
                    <input
                      aria-label={`${provider().name} ${t("modelAccess.apiKey")}`}
                      autocomplete="off"
                      placeholder={t("modelAccess.apiKeyPlaceholder")}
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
                      {t("modelAccess.saveApiKey")}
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
                    {t("modelAccess.loginOAuth")}
                  </button>
                </Show>
                <button
                  class="settings-action settings-action--muted"
                  disabled={busy() || !provider().credentialType}
                  type="button"
                  onClick={() => void logout()}
                >
                  {t("modelAccess.logout")}
                </button>
                <button
                  class="settings-action settings-action--muted"
                  disabled={busy()}
                  type="button"
                  onClick={() =>
                    void reload(
                      provider().id,
                      t("modelAccess.providerRefreshed", {
                        name: provider().name,
                      }),
                    )
                  }
                >
                  {t("modelAccess.refreshProvider")}
                </button>
              </div>

              <div class="model-access__models">
                <div class="model-access__models-heading">
                  <div>
                    <h4>{t("modelAccess.modelList")}</h4>
                    <p>
                      {t("modelAccess.knownModels", {
                        count: selectedProviderModels().length,
                      })}
                    </p>
                  </div>
                  <div class="model-access__model-tools">
                    <label class="model-access__search model-access__search--model">
                      <span class="sr-only">
                        {t("modelAccess.searchModels")}
                      </span>
                      <input
                        aria-label={t("modelAccess.searchModels")}
                        placeholder={t("modelAccess.searchModels")}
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
                      {t("modelAccess.showDisabled")}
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
                            {t("modelAccess.enableModel", {
                              label: model.alias || model.name,
                            })}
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
                              {model.contextWindow.toLocaleString()}{" "}
                              {t("modelAccess.context")}
                            </span>
                            <span>
                              {model.maxTokens.toLocaleString()}{" "}
                              {t("modelAccess.output")}
                            </span>
                            <span>
                              {model.input
                                .map((input) => t(`common.${input}`))
                                .join(" / ")}
                            </span>
                            <Show when={model.reasoning}>
                              <span>
                                {t("modelAccess.reasoning")} ·{" "}
                                {model.thinkingLevels
                                  .filter((level) => level !== "off")
                                  .map((level) => t(`model.thinking.${level}`))
                                  .join(" / ")}
                              </span>
                            </Show>
                            <Show when={model.availability !== "available"}>
                              <span class="is-warning">
                                {modelAvailability(model, t)}
                              </span>
                            </Show>
                          </div>
                        </div>
                        <button
                          aria-label={t("modelAccess.editModel", {
                            label: model.alias || model.name,
                          })}
                          class="settings-icon-button"
                          type="button"
                          onClick={() => {
                            setEditingModel(model);
                            setModelDialogOpen(true);
                          }}
                        >
                          {t("common.edit")}
                        </button>
                      </div>
                    )}
                  </For>
                  <Show when={selectedModels().length === 0}>
                    <p class="model-access__empty">
                      {t("modelAccess.noModels")}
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
                  ＋ {t("modelAccess.addModel")}
                </button>
              </div>

              <Show when={provider().refreshError}>
                <p class="settings-form-error" role="alert">
                  {t("modelAccess.refreshFailed", {
                    error: provider().refreshError ?? "",
                  })}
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
