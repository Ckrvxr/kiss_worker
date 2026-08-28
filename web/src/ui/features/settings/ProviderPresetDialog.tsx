import { For, Show, createSignal } from "solid-js";
import type { AgentProviderPreset } from "../../../bridge/agent-contract";
import { useI18n } from "../../../i18n/i18n";

export type ProviderPresetDialogProps = {
  presets: AgentProviderPreset[];
  busy?: boolean;
  onClose: () => void;
  onConfirm: (providerId: string) => void;
  onCustom: () => void;
};

export function ProviderPresetDialog(props: ProviderPresetDialogProps) {
  const { t } = useI18n();
  const [selectedProviderId, setSelectedProviderId] = createSignal<string>();

  return (
    <div class="settings-modal-backdrop" role="presentation">
      <section
        aria-labelledby="provider-preset-dialog-title"
        aria-modal="true"
        class="settings-modal settings-modal--provider"
        role="dialog"
      >
        <div class="settings-modal__header">
          <div>
            <p class="settings-modal__eyebrow">
              {t("modelAccess.providerPresetEyebrow")}
            </p>
            <h3 id="provider-preset-dialog-title">
              {t("modelAccess.providerPresetTitle")}
            </h3>
          </div>
          <button
            aria-label={t("modelAccess.providerPresetClose")}
            class="settings-modal__close"
            type="button"
            onClick={props.onClose}
          >
            ×
          </button>
        </div>
        <p class="settings-modal__description">
          {t("modelAccess.providerPresetDescription")}
        </p>
        <div class="model-access__provider-presets">
          <For each={props.presets}>
            {(preset) => (
              <button
                aria-label={preset.name}
                aria-pressed={selectedProviderId() === preset.id}
                class={`model-access__provider-preset ${selectedProviderId() === preset.id ? "is-selected" : ""}`}
                disabled={props.busy}
                type="button"
                onClick={() => setSelectedProviderId(preset.id)}
              >
                <strong>{preset.name}</strong>
                <small>{preset.id}</small>
              </button>
            )}
          </For>
        </div>
        <Show when={props.presets.length === 0}>
          <p class="model-access__empty">
            {t("modelAccess.noProviderPresets")}
          </p>
        </Show>
        <button
          class="settings-action settings-action--link model-access__custom-provider-option"
          disabled={props.busy}
          type="button"
          onClick={props.onCustom}
        >
          ＋ {t("modelAccess.addCustomProvider")}
        </button>
        <div class="settings-modal__footer">
          <button
            class="settings-action settings-action--muted"
            disabled={props.busy}
            type="button"
            onClick={props.onClose}
          >
            {t("common.cancel")}
          </button>
          <button
            class="settings-action"
            disabled={props.busy || !selectedProviderId()}
            type="button"
            onClick={() => {
              const providerId = selectedProviderId();
              if (providerId) props.onConfirm(providerId);
            }}
          >
            {t("modelAccess.confirmAddProvider")}
          </button>
        </div>
      </section>
    </div>
  );
}
