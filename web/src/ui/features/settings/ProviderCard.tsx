import { For, Show } from "solid-js";
import type {
  AgentModel,
  AgentModelOrderMode,
  AgentProvider,
} from "../../../bridge/agent-contract";
import { useI18n, type Translate } from "../../../i18n/i18n";
import { Icon } from "../../components/Icon";

export type ProviderCardProps = {
  provider: AgentProvider;
  models: AgentModel[];
  expanded: boolean;
  busy: boolean;
  apiKey: string;
  modelQuery: string;
  onToggleExpanded: () => void;
  onToggleProvider: () => void;
  onToggleModel: (model: AgentModel) => void;
  onLogin: () => void;
  onLogout: () => void;
  onEditProvider: () => void;
  onDeleteProvider: () => void;
  onEditModel: (model: AgentModel) => void;
  onDeleteModel: (model: AgentModel) => void;
  onAddModel: () => void;
  onApiKeyInput: (value: string) => void;
  onModelQueryInput: (value: string) => void;
  modelOrderMode: AgentModelOrderMode;
  onModelOrderModeChange: (mode: AgentModelOrderMode) => void;
  onKeyboardModelReorder: (modelId: string, direction: -1 | 1) => void;
  onModelDragStart: (model: AgentModel, event: DragEvent) => void;
  onModelDragEnd: () => void;
  onModelDragOver: (modelId: string, event: DragEvent) => void;
  onModelDrop: (event: DragEvent) => void;
  modelDraggingId?: string;
  modelDropPosition?: {
    modelId: string;
    position: "before" | "after";
  };
  onKeyboardReorder: (direction: -1 | 1) => void;
  onDragStart: (event: DragEvent) => void;
  onDragEnd: () => void;
  onDragOver: (event: DragEvent) => void;
  onDrop: (event: DragEvent) => void;
  dragging: boolean;
  dropPosition?: "before" | "after";
};

function modelAvailability(model: AgentModel, t: Translate): string {
  if (model.availability === "not_found")
    return t("modelAccess.availability.notFound");
  if (model.availability === "unauthenticated")
    return t("modelAccess.availability.unauthenticated");
  return model.source === "manual"
    ? t("modelAccess.availability.manual")
    : t("modelAccess.availability.connected");
}

function statusLabel(provider: AgentProvider, t: Translate): string {
  if (!provider.enabled) return t("modelAccess.status.disabled");
  if (provider.status === "ready") return t("modelAccess.status.ready");
  if (provider.status === "error") return t("modelAccess.status.error");
  if (provider.status === "not_configured")
    return t("modelAccess.status.unconfigured");
  return t("modelAccess.status.credentialCheck");
}

function statusClass(provider: AgentProvider): string {
  if (!provider.enabled) return "disabled";
  return provider.status === "ready" ? "ready" : "attention";
}

function providerDomain(provider: AgentProvider): string {
  const baseUrl = provider.config?.baseUrl?.trim();
  if (!baseUrl) return "—";
  try {
    return new URL(baseUrl).hostname || "—";
  } catch {
    return "—";
  }
}

export function ProviderCard(props: ProviderCardProps) {
  const { t } = useI18n();
  const providerLabel = () => props.provider.alias || props.provider.name;
  const detailId = () => `provider-detail-${props.provider.id}`;

  return (
    <article
      class={`model-access__provider-card ${props.expanded ? "is-expanded" : ""} ${props.dragging ? "is-dragging" : ""}`}
      data-provider-id={props.provider.id}
      data-drop-position={props.dropPosition}
      role="listitem"
      onDragOver={props.onDragOver}
      onDrop={props.onDrop}
    >
      <header class="model-access__provider-card-header">
        <div class="model-access__provider-card-leading">
          <button
            aria-keyshortcuts="ArrowUp ArrowDown"
            aria-label={t("modelAccess.dragProvider", {
              name: providerLabel(),
            })}
            class="model-access__drag-handle model-access__icon-tile"
            draggable={!props.busy}
            title={t("modelAccess.dragProvider", { name: providerLabel() })}
            type="button"
            onClick={(event) => event.preventDefault()}
            onDragEnd={props.onDragEnd}
            onDragStart={props.onDragStart}
            onKeyDown={(event) => {
              if (event.key === "ArrowUp" || event.key === "ArrowDown") {
                event.preventDefault();
                props.onKeyboardReorder(event.key === "ArrowUp" ? -1 : 1);
              }
            }}
          >
            <Icon name="grip-vertical" size={18} />
          </button>
          <button
            aria-controls={detailId()}
            aria-expanded={props.expanded}
            aria-label={t(
              props.expanded
                ? "modelAccess.collapseProvider"
                : "modelAccess.expandProvider",
              { name: providerLabel() },
            )}
            class="model-access__provider-card-toggle"
            type="button"
            onClick={props.onToggleExpanded}
          >
            <span class="model-access__provider-card-heading">
              <strong>{providerLabel()}</strong>
              <span class="model-access__provider-card-summary">
                <span
                  class={`model-access__status model-access__status--${statusClass(props.provider)}`}
                >
                  <span aria-hidden="true" class="model-access__status-dot" />
                  {statusLabel(props.provider, t)}
                </span>
                <span>
                  {t("modelAccess.providerModelCount", {
                    enabled: props.provider.enabledModelCount,
                    available: props.provider.availableModelCount,
                  })}
                </span>
              </span>
            </span>
            <span
              aria-hidden="true"
              class="model-access__provider-card-chevron"
            >
              <Icon
                name={props.expanded ? "chevron-up" : "chevron-down"}
                size={18}
              />
            </span>
          </button>
        </div>

        <div class="model-access__provider-card-actions">
          <label class="settings-toggle settings-toggle--compact">
            <span class="sr-only">
              {t("modelAccess.enableProvider", { name: providerLabel() })}
            </span>
            <input
              checked={props.provider.enabled}
              disabled={props.busy}
              type="checkbox"
              onChange={props.onToggleProvider}
            />
            <span aria-hidden="true" class="settings-toggle__track" />
          </label>
        </div>
      </header>

      <Show when={props.expanded}>
        <div class="model-access__provider-card-detail" id={detailId()}>
          <div class="model-access__detail-actions">
            <Show when={!props.provider.isBuiltin}>
              <div class="model-access__provider-summary">
                <div class="model-access__provider-summary-item">
                  <strong>{t("modelAccess.customProvider")}</strong>
                </div>
                <div class="model-access__provider-summary-item">
                  <span>{t("modelAccess.providerDomain")}</span>
                  <strong>{providerDomain(props.provider)}</strong>
                </div>
                <div class="model-access__provider-summary-item">
                  <span>{t("modelAccess.availableModelCount")}</span>
                  <strong>
                    {t("modelAccess.availableModelValue", {
                      count: props.provider.availableModelCount,
                    })}
                  </strong>
                </div>
              </div>
            </Show>
            <Show when={props.provider.isBuiltin}>
              <div>
                <p class="model-access__detail-eyebrow">
                  {t("modelAccess.builtInProvider")}
                </p>
                <p class="model-access__detail-hint">
                  {t("modelAccess.providerModelCount", {
                    enabled: props.provider.enabledModelCount,
                    available: props.provider.availableModelCount,
                  })}
                </p>
              </div>
            </Show>
            <div class="model-access__detail-action-buttons">
              <Show when={props.provider.credentialType === "oauth"}>
                <button
                  class="settings-icon-button"
                  disabled={props.busy}
                  type="button"
                  onClick={props.onLogout}
                >
                  {t("modelAccess.logout")}
                </button>
              </Show>
              <Show when={!props.provider.isBuiltin}>
                <button
                  aria-label={t("modelAccess.editProvider")}
                  class="settings-icon-button"
                  type="button"
                  onClick={props.onEditProvider}
                >
                  {t("modelAccess.editProvider")}
                </button>
                <button
                  aria-label={t("modelAccess.deleteProvider")}
                  class="settings-icon-button model-access__danger-button"
                  disabled={props.busy}
                  type="button"
                  onClick={props.onDeleteProvider}
                >
                  {t("modelAccess.deleteProvider")}
                </button>
              </Show>
            </div>
          </div>

          <Show when={props.provider.isBuiltin && props.provider.auth.apiKey}>
            <div class="model-access__auth-row">
              <label class="settings-field settings-field--wide">
                <span>{t("modelAccess.apiKey")}</span>
                <input
                  aria-label={`${props.provider.name} ${t("modelAccess.apiKey")}`}
                  autocomplete="off"
                  placeholder={t("modelAccess.apiKeyPlaceholder")}
                  type="password"
                  value={props.apiKey}
                  onInput={(event) =>
                    props.onApiKeyInput(event.currentTarget.value)
                  }
                />
              </label>
            </div>
          </Show>

          <Show when={props.provider.auth.oauth}>
            <div class="model-access__actions">
              <button
                class="settings-action"
                disabled={props.busy}
                type="button"
                onClick={props.onLogin}
              >
                {t("modelAccess.loginOAuth")}
              </button>
            </div>
          </Show>

          <section
            aria-label={`${props.provider.name} ${t("modelAccess.modelList")}`}
            class="model-access__models"
          >
            <div class="model-access__models-heading">
              <div>
                <h4>{t("modelAccess.modelList")}</h4>
              </div>
              <div class="model-access__model-tools">
                <label class="model-access__search model-access__search--model">
                  <Icon name="search" size={15} />
                  <span class="sr-only">{t("modelAccess.searchModels")}</span>
                  <input
                    aria-label={t("modelAccess.searchModels")}
                    placeholder={t("modelAccess.searchModels")}
                    type="search"
                    value={props.modelQuery}
                    onInput={(event) =>
                      props.onModelQueryInput(event.currentTarget.value)
                    }
                  />
                </label>
                <label class="model-access__model-order">
                  <span class="sr-only">{t("modelAccess.modelOrder")}</span>
                  <select
                    aria-label={t("modelAccess.modelOrder")}
                    disabled={props.busy}
                    value={props.modelOrderMode}
                    onChange={(event) =>
                      props.onModelOrderModeChange(
                        event.currentTarget.value as AgentModelOrderMode,
                      )
                    }
                  >
                    <option value="manual">
                      {t("modelAccess.modelOrderManual")}
                    </option>
                    <option value="automatic">
                      {t("modelAccess.modelOrderAutomatic")}
                    </option>
                  </select>
                </label>
              </div>
            </div>
            <div class="model-access__model-list">
              <For each={props.models}>
                {(model) => (
                  <div
                    class={`model-access__model-row ${props.modelOrderMode === "manual" ? "is-sortable" : ""} ${props.modelDraggingId === model.id ? "is-dragging" : ""} ${model.enabled ? "" : "is-disabled"}`}
                    data-drop-position={
                      props.modelDropPosition?.modelId === model.id
                        ? props.modelDropPosition.position
                        : undefined
                    }
                    data-model-id={model.id}
                    onDragOver={(event) =>
                      props.onModelDragOver(model.id, event)
                    }
                    onDrop={props.onModelDrop}
                  >
                    <label class="settings-toggle settings-toggle--model">
                      <span class="sr-only">
                        {t("modelAccess.enableModel", {
                          label: model.alias || model.name,
                        })}
                      </span>
                      <input
                        checked={model.enabled}
                        disabled={
                          props.busy || model.availability === "not_found"
                        }
                        type="checkbox"
                        onChange={() => props.onToggleModel(model)}
                      />
                      <span aria-hidden="true" class="settings-toggle__track" />
                    </label>
                    <Show when={props.modelOrderMode === "manual"}>
                      <button
                        aria-keyshortcuts="ArrowUp ArrowDown"
                        aria-label={t("modelAccess.dragModel", {
                          label: model.alias || model.name,
                        })}
                        class="model-access__model-drag-handle model-access__icon-tile"
                        draggable={!props.busy}
                        title={t("modelAccess.dragModel", {
                          label: model.alias || model.name,
                        })}
                        type="button"
                        onClick={(event) => event.preventDefault()}
                        onDragEnd={props.onModelDragEnd}
                        onDragStart={(event) =>
                          props.onModelDragStart(model, event)
                        }
                        onKeyDown={(event) => {
                          if (
                            event.key === "ArrowUp" ||
                            event.key === "ArrowDown"
                          ) {
                            event.preventDefault();
                            props.onKeyboardModelReorder(
                              model.id,
                              event.key === "ArrowUp" ? -1 : 1,
                            );
                          }
                        }}
                      >
                        <Icon name="grip-vertical" size={16} />
                      </button>
                    </Show>
                    <div class="model-access__model-copy">
                      <strong>{model.alias || model.name}</strong>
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
                        <Show
                          when={
                            model.availability === "not_found" ||
                            model.availability === "unauthenticated"
                          }
                        >
                          <span class="is-warning">
                            {modelAvailability(model, t)}
                          </span>
                        </Show>
                      </div>
                    </div>
                    <div class="model-access__model-actions">
                      <button
                        aria-label={t("modelAccess.deleteModelLabel", {
                          label: model.alias || model.name,
                        })}
                        class="settings-icon-button model-access__danger-button"
                        disabled={props.busy}
                        type="button"
                        onClick={() => props.onDeleteModel(model)}
                      >
                        {t("modelAccess.deleteModel")}
                      </button>
                      <button
                        aria-label={t("modelAccess.editModel", {
                          label: model.alias || model.name,
                        })}
                        class="settings-icon-button"
                        type="button"
                        onClick={() => props.onEditModel(model)}
                      >
                        {t("common.edit")}
                      </button>
                    </div>
                  </div>
                )}
              </For>
              <Show when={props.models.length === 0}>
                <p class="model-access__empty">{t("modelAccess.noModels")}</p>
              </Show>
            </div>
            <button
              class="settings-action settings-action--muted model-access__add-model"
              type="button"
              onClick={props.onAddModel}
            >
              ＋ {t("modelAccess.addModel")}
            </button>
          </section>

          <Show when={props.provider.refreshError}>
            <p class="settings-form-error" role="alert">
              {t("modelAccess.refreshFailed", {
                error: props.provider.refreshError ?? "",
              })}
            </p>
          </Show>
        </div>
      </Show>
    </article>
  );
}
