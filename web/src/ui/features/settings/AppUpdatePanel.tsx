import { createSignal, onMount, Show } from "solid-js";
import { useI18n } from "../../../i18n/i18n";
import webPackage from "../../../../package.json";
import type { AgentClient, UpdateStatus } from "../../../client/agent-contract";

type UpdateCheckStatus = "idle" | "checking" | "ready" | "error";

export function AppUpdatePanel(props: { agentBridge?: AgentClient }) {
  const { t } = useI18n();
  const [status, setStatus] = createSignal<UpdateCheckStatus>("idle");
  const [result, setResult] = createSignal<UpdateStatus>();

  const checkForUpdates = async () => {
    setStatus("checking");
    try {
      const update = props.agentBridge?.getUpdateStatus
        ? await props.agentBridge.getUpdateStatus()
        : {
            currentVersion: webPackage.version,
            status: "unconfigured" as const,
            checkedAt: new Date().toISOString(),
            message: t("settings.update.notConfigured"),
          };
      setResult(update);
      setStatus("ready");
    } catch {
      setStatus("error");
    }
  };

  onMount(() => void checkForUpdates());

  return (
    <section aria-labelledby="settings-update-title" class="settings-update">
      <div class="settings-update__copy">
        <h3 id="settings-update-title">{t("settings.update.title")}</h3>
        <p>
          {t("settings.update.currentVersion", {
            version: result()?.currentVersion ?? webPackage.version,
          })}
        </p>
        <p class="settings-update__note">{t("settings.update.manualOnly")}</p>
        <Show when={status() === "checking"}>
          <p aria-live="polite" class="settings-update__status" role="status">
            {t("settings.update.checking")}
          </p>
        </Show>
        <Show when={status() === "error"}>
          <p
            aria-live="polite"
            class="settings-update__status settings-update__status--error"
            role="alert"
          >
            {t("settings.update.requestFailed")}
          </p>
        </Show>
        <Show when={status() === "ready" && result()}>
          {(update) => (
            <p aria-live="polite" class="settings-update__status" role="status">
              {update().status === "available"
                ? t("settings.update.available", {
                    version: update().latestVersion ?? "",
                  })
                : update().status === "up-to-date"
                  ? t("settings.update.upToDate")
                  : t("settings.update.notConfigured")}
              <Show when={update().releaseUrl}>
                {(url) => (
                  <a href={url()} rel="noreferrer" target="_blank">
                    {t("settings.update.openRelease")}
                  </a>
                )}
              </Show>
            </p>
          )}
        </Show>
      </div>
      <button
        class="settings-action"
        disabled={status() === "checking"}
        type="button"
        onClick={checkForUpdates}
      >
        {status() === "checking"
          ? t("settings.update.checking")
          : t("settings.update.check")}
      </button>
    </section>
  );
}
