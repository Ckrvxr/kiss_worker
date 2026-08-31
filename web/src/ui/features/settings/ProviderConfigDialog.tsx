import { Show, createSignal, onMount } from "solid-js";
import type {
  AgentProvider,
  AgentProviderConfigInput,
  ModelApiFormat,
} from "../../../client/agent-contract";
import { useI18n } from "../../../i18n/i18n";
import { Icon } from "../../components/Icon";

type ProviderAuthMethod = "oauth" | "api_key";

export type ProviderConfigDialogProps = {
  provider?: AgentProvider;
  apiKey?: string;
  apiKeyOnly?: boolean;
  onClose: () => void;
  onRevealApiKeyLength?: () => Promise<number | undefined>;
  onRevealApiKey?: () => Promise<string | undefined>;
  onLoginOAuth?: () => void;
  onSave: (input: AgentProviderConfigInput, apiKey?: string) => void;
  onSaveApiKey?: (apiKey?: string) => void;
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

const apiFormatLabelKeys: Record<ModelApiFormat, string> = {
  "anthropic-messages": "modelAccess.apiFormat.anthropic",
  "openai-completions": "modelAccess.apiFormat.completions",
  "openai-responses": "modelAccess.apiFormat.responses",
};

function defaultHeader(format: ModelApiFormat) {
  return format === "anthropic-messages" ? "x-api-key" : "Authorization";
}

export function ProviderConfigDialog(props: ProviderConfigDialogProps) {
  const { t } = useI18n();
  const provider = () => props.provider;
  const supportsOAuth = () => Boolean(provider()?.auth.oauth);
  const supportsApiKey = () => !provider() || Boolean(provider()?.auth.apiKey);
  const [authMethod, setAuthMethod] = createSignal<ProviderAuthMethod>(
    supportsOAuth() ? "oauth" : "api_key",
  );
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
  const [apiKey, setApiKey] = createSignal(props.apiKey ?? "");
  const [apiKeyChanged, setApiKeyChanged] = createSignal(Boolean(props.apiKey));
  const [apiKeyLength, setApiKeyLength] = createSignal<number>();
  const [apiKeyVisible, setApiKeyVisible] = createSignal(false);
  const [apiKeyLoading, setApiKeyLoading] = createSignal(false);
  const [error, setError] = createSignal<string>();
  const hasStoredApiKey = () => provider()?.credentialType === "api_key";
  const showAuthMethodSelector = () => supportsOAuth() && supportsApiKey();

  const loadApiKeyLength = async () => {
    if (
      !hasStoredApiKey() ||
      !props.onRevealApiKeyLength ||
      apiKeyLength() !== undefined
    )
      return;
    try {
      const length = await props.onRevealApiKeyLength();
      if (
        typeof length === "number" &&
        Number.isInteger(length) &&
        length > 0 &&
        length <= 8192
      ) {
        setApiKeyLength(length);
      }
    } catch {
      // A missing length is safe; the input will use a generic mask.
    }
  };

  onMount(() => {
    if (authMethod() === "api_key") void loadApiKeyLength();
  });

  const selectAuthMethod = (method: ProviderAuthMethod) => {
    setAuthMethod(method);
    if (method === "api_key") void loadApiKeyLength();
  };

  const toggleApiKeyVisibility = async () => {
    if (apiKeyVisible()) {
      setApiKeyVisible(false);
      if (!apiKeyChanged()) setApiKey("");
      return;
    }
    if (apiKey()) {
      setApiKeyVisible(true);
      return;
    }
    if (!hasStoredApiKey() || !props.onRevealApiKey) {
      setApiKeyVisible(true);
      return;
    }
    setApiKeyLoading(true);
    setError(undefined);
    try {
      const currentApiKey = await props.onRevealApiKey();
      if (currentApiKey) {
        setApiKey(currentApiKey);
        setApiKeyVisible(true);
      }
    } catch {
      setError(t("providerDialog.apiKeyRevealFailed"));
    } finally {
      setApiKeyLoading(false);
    }
  };

  const changeFormat = (value: ModelApiFormat) => {
    const previousDefault = defaultHeader(apiFormat());
    setApiFormat(value);
    if (!authHeaderName() || authHeaderName() === previousDefault) {
      setAuthHeaderName(defaultHeader(value));
    }
  };

  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    if (props.apiKeyOnly) {
      props.onSaveApiKey?.(apiKeyChanged() ? apiKey() : undefined);
      return;
    }
    if (!name().trim() || !baseUrl().trim()) {
      setError(t("providerDialog.validation"));
      return;
    }
    props.onSave(
      {
        providerId: providerId().trim() || undefined,
        name: name().trim(),
        baseUrl: baseUrl().trim(),
        modelsUrl: modelsUrl().trim() || undefined,
        apiFormat: apiFormat(),
        authHeaderName: authHeaderName().trim() || defaultHeader(apiFormat()),
      },
      apiKeyChanged() ? apiKey() : undefined,
    );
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
            <h3 id="provider-config-dialog-title">
              {props.apiKeyOnly
                ? t("providerDialog.editConfigTitle")
                : provider()
                  ? t("providerDialog.editTitle")
                  : t("providerDialog.addTitle")}
            </h3>
          </div>
          <button
            aria-label={t("providerDialog.close")}
            class="settings-modal__close"
            type="button"
            onClick={props.onClose}
          >
            ×
          </button>
        </div>
        <form class="settings-modal__form" onSubmit={submit}>
          <Show when={!props.apiKeyOnly}>
            <label class="settings-field settings-field--wide">
              <span>{t("providerDialog.name")}</span>
              <input
                aria-label={t("providerDialog.name")}
                required
                value={name()}
                onInput={(event) => setName(event.currentTarget.value)}
              />
            </label>
            <label class="settings-field settings-field--wide">
              <span>{t("providerDialog.id")}</span>
              <input
                aria-label={t("providerDialog.id")}
                disabled={Boolean(provider())}
                placeholder={t("providerDialog.idPlaceholder")}
                value={providerId()}
                onInput={(event) => setProviderId(event.currentTarget.value)}
              />
            </label>
            <label class="settings-field settings-field--wide">
              <span>{t("providerDialog.baseUrl")}</span>
              <input
                aria-label={t("providerDialog.baseUrl")}
                placeholder={t("providerDialog.baseUrlPlaceholder")}
                required
                type="url"
                value={baseUrl()}
                onInput={(event) => setBaseUrl(event.currentTarget.value)}
              />
            </label>
            <label class="settings-field settings-field--wide">
              <span>{t("providerDialog.modelsUrl")}</span>
              <input
                aria-label={t("providerDialog.modelsUrl")}
                placeholder={t("providerDialog.modelsUrlPlaceholder")}
                type="url"
                value={modelsUrl()}
                onInput={(event) => setModelsUrl(event.currentTarget.value)}
              />
            </label>
            <label class="settings-field settings-field--wide">
              <span>{t("providerDialog.apiFormat")}</span>
              <select
                aria-label={t("providerDialog.apiFormat")}
                value={apiFormat()}
                onChange={(event) =>
                  changeFormat(event.currentTarget.value as ModelApiFormat)
                }
              >
                {apiFormats.map((format) => (
                  <option value={format.id}>
                    {t(apiFormatLabelKeys[format.id])}
                  </option>
                ))}
              </select>
            </label>
            <label class="settings-field settings-field--wide">
              <span>{t("providerDialog.authHeader")}</span>
              <input
                aria-label={t("providerDialog.authHeader")}
                placeholder={defaultHeader(apiFormat())}
                value={authHeaderName()}
                onInput={(event) =>
                  setAuthHeaderName(event.currentTarget.value)
                }
              />
              <small>{t("providerDialog.authHeaderHelp")}</small>
            </label>
          </Show>
          <Show when={showAuthMethodSelector()}>
            <fieldset class="settings-fieldset settings-auth-methods">
              <legend>{t("providerDialog.authMethod")}</legend>
              <div class="settings-chip-list">
                <label
                  class={`settings-chip ${authMethod() === "oauth" ? "is-selected" : ""}`}
                >
                  <input
                    aria-label={t("providerDialog.oauth")}
                    checked={authMethod() === "oauth"}
                    name="provider-auth-method"
                    type="radio"
                    value="oauth"
                    onClick={() => selectAuthMethod("oauth")}
                    onChange={() => selectAuthMethod("oauth")}
                  />
                  <span>{t("providerDialog.oauth")}</span>
                </label>
                <label
                  class={`settings-chip ${authMethod() === "api_key" ? "is-selected" : ""}`}
                >
                  <input
                    aria-label={t("providerDialog.apiKeyMethod")}
                    checked={authMethod() === "api_key"}
                    name="provider-auth-method"
                    type="radio"
                    value="api_key"
                    onClick={() => selectAuthMethod("api_key")}
                    onChange={() => selectAuthMethod("api_key")}
                  />
                  <span>{t("providerDialog.apiKeyMethod")}</span>
                </label>
              </div>
            </fieldset>
          </Show>
          <Show when={supportsOAuth()}>
            <div
              class="settings-auth-method-action"
              hidden={authMethod() !== "oauth"}
            >
              <p class="settings-field-hint">
                {t("providerDialog.oauthDescription")}
              </p>
              <button
                class="settings-action"
                disabled={!props.onLoginOAuth}
                type="button"
                onClick={props.onLoginOAuth}
              >
                {t("modelAccess.loginOAuth")}
              </button>
            </div>
          </Show>
          <Show when={supportsApiKey()}>
            <div hidden={authMethod() !== "api_key"}>
              <label class="settings-field settings-field--wide">
                <span>{t("providerDialog.apiKey")}</span>
                <div class="settings-secret-control">
                  <input
                    aria-label={t("providerDialog.apiKey")}
                    autocomplete="new-password"
                    placeholder={
                      hasStoredApiKey()
                        ? "*".repeat(apiKeyLength() ?? 3)
                        : t("providerDialog.apiKeyPlaceholder")
                    }
                    type={apiKeyVisible() ? "text" : "password"}
                    value={apiKey()}
                    onInput={(event) => {
                      setApiKey(event.currentTarget.value);
                      setApiKeyChanged(true);
                    }}
                  />
                  <button
                    aria-busy={apiKeyLoading()}
                    aria-label={t(
                      apiKeyVisible()
                        ? "providerDialog.hideApiKey"
                        : "providerDialog.showApiKey",
                    )}
                    class="settings-secret-toggle"
                    disabled={apiKeyLoading()}
                    title={t(
                      apiKeyVisible()
                        ? "providerDialog.hideApiKey"
                        : "providerDialog.showApiKey",
                    )}
                    type="button"
                    onClick={() => void toggleApiKeyVisibility()}
                  >
                    <Icon
                      name={apiKeyVisible() ? "eye-off" : "eye"}
                      size={18}
                    />
                  </button>
                </div>
              </label>
            </div>
          </Show>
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
              {t("common.cancel")}
            </button>
            <button
              class="settings-button settings-button--primary"
              hidden={props.apiKeyOnly && authMethod() !== "api_key"}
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
