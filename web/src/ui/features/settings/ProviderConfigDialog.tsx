import { createSignal } from "solid-js";
import type {
  AgentProvider,
  AgentProviderConfigInput,
  ModelApiFormat,
} from "../../../bridge/agent-contract";
import { useI18n } from "../../../i18n/i18n";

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
      setError(t("providerDialog.validation"));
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
            <p class="settings-detail__eyebrow">
              {t("providerDialog.eyebrow")}
            </p>
            <h3 id="provider-config-dialog-title">
              {provider()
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
              onInput={(event) => setAuthHeaderName(event.currentTarget.value)}
            />
            <small>{t("providerDialog.authHeaderHelp")}</small>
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
