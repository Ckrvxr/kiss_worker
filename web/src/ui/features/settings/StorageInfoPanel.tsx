import { For, Show, createSignal, onMount } from "solid-js";

import type {
  AgentClient,
  StorageLocation,
  StorageLocationKind,
} from "../../../client/agent-contract";
import { useI18n } from "../../../i18n/i18n";

type LoadState = "loading" | "ready" | "error";

const LOCATION_DEFINITIONS: readonly {
  kind: StorageLocationKind;
  labelKey: string;
}[] = [
  { kind: "database", labelKey: "settings.storage.location.database" },
  { kind: "pi-agent", labelKey: "settings.storage.location.piAgent" },
  { kind: "sessions", labelKey: "settings.storage.location.sessions" },
  { kind: "context", labelKey: "settings.storage.location.context" },
];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes;
  let unit = -1;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value >= 10 ? value.toFixed(0) : value.toFixed(1)} ${units[unit]}`;
}

export function StorageInfoPanel(props: { agentBridge?: AgentClient }) {
  const { t } = useI18n();
  const [state, setState] = createSignal<LoadState>("loading");
  const [locations, setLocations] = createSignal<StorageLocation[]>([]);
  let requestSequence = 0;

  const load = async () => {
    const sequence = ++requestSequence;
    setState("loading");
    try {
      if (!props.agentBridge?.getStorageInfo) {
        throw new Error("Storage info bridge is unavailable");
      }
      const response = await props.agentBridge.getStorageInfo();
      if (sequence !== requestSequence) return;
      setLocations(response.locations);
      setState("ready");
    } catch {
      if (sequence !== requestSequence) return;
      setLocations([]);
      setState("error");
    }
  };

  onMount(() => void load());

  const locationFor = (kind: StorageLocationKind) =>
    locations().find((location) => location.kind === kind);

  return (
    <section
      aria-busy={state() === "loading"}
      aria-labelledby="storage-info-panel-title"
      class="storage-info"
    >
      <div class="storage-info__toolbar">
        <div>
          <h3 id="storage-info-panel-title">
            {t("settings.storage.panelTitle")}
          </h3>
          <p>{t("settings.storage.panelDescription")}</p>
        </div>
        <button
          class="settings-action"
          disabled={state() === "loading"}
          type="button"
          onClick={() => void load()}
        >
          {t("settings.storage.refresh")}
        </button>
      </div>

      <p aria-live="polite" class="sr-only" role="status">
        {state() === "loading"
          ? t("settings.storage.loading")
          : state() === "error"
            ? t("settings.storage.requestFailed")
            : t("settings.storage.loaded")}
      </p>

      <Show when={state() === "error"}>
        <p class="storage-info__error" role="alert">
          {t("settings.storage.requestFailedDescription")}
        </p>
      </Show>

      <ul
        aria-label={t("settings.storage.locations")}
        class="storage-info__list"
      >
        <For each={LOCATION_DEFINITIONS}>
          {(definition) => {
            const location = () => locationFor(definition.kind);
            return (
              <li class="storage-info__item">
                <div class="storage-info__copy">
                  <strong>{t(definition.labelKey)}</strong>
                  <code>
                    {location()?.path ?? t("settings.storage.notAvailable")}
                  </code>
                </div>
                <div class="storage-info__summary">
                  <Show
                    when={location()}
                    fallback={<span>{t("settings.storage.notAvailable")}</span>}
                  >
                    {(current) => (
                      <>
                        <span>
                          {current().exists
                            ? t("settings.storage.present")
                            : t("settings.storage.missing")}
                        </span>
                        <span>{formatBytes(current().sizeBytes)}</span>
                        <span>
                          {t("settings.storage.fileCount", {
                            count: current().fileCount,
                          })}
                        </span>
                      </>
                    )}
                  </Show>
                </div>
              </li>
            );
          }}
        </For>
      </ul>
    </section>
  );
}
