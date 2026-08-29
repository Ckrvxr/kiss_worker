import { createSignal, Show } from "solid-js";
import { useI18n } from "../../../i18n/i18n";
import webPackage from "../../../../package.json";

type UpdateCheckStatus = "idle" | "checking" | "unavailable";

export function AppUpdatePanel() {
  const { t } = useI18n();
  const [status, setStatus] = createSignal<UpdateCheckStatus>("idle");

  const checkForUpdates = () => {
    setStatus("checking");
    // The release manifest and installer are intentionally not assumed here.
    // Keep the interaction ready for that service without silently downloading
    // or installing anything.
    void Promise.resolve().then(() => setStatus("unavailable"));
  };

  return (
    <section aria-labelledby="settings-update-title" class="settings-update">
      <div class="settings-update__copy">
        <h3 id="settings-update-title">{t("settings.update.title")}</h3>
        <p>
          {t("settings.update.currentVersion", {
            version: webPackage.version,
          })}
        </p>
        <p class="settings-update__note">{t("settings.update.manualOnly")}</p>
        <Show when={status() === "unavailable"}>
          <p aria-live="polite" class="settings-update__status" role="status">
            {t("settings.update.unavailable")}
          </p>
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
