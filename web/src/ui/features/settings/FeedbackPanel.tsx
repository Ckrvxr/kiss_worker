import { Show, createSignal } from "solid-js";
import type { AgentClient } from "../../../client/agent-contract";
import { useI18n } from "../../../i18n/i18n";

function redact(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redact);
  if (!value || typeof value !== "object") return value;
  const result: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (/(?:key|token|secret|password|credential|authorization)/iu.test(key)) {
      result[key] = "[redacted]";
    } else {
      result[key] = redact(entry);
    }
  }
  return result;
}

export function FeedbackPanel(props: { agentBridge?: AgentClient }) {
  const { t } = useI18n();
  const [message, setMessage] = createSignal<string>();
  const [busy, setBusy] = createSignal(false);

  const buildReport = async (): Promise<string> => {
    const [settings, storage, environment] = await Promise.all([
      props.agentBridge?.loadSettings?.() ?? Promise.resolve({}),
      props.agentBridge?.getStorageInfo?.() ?? Promise.resolve(undefined),
      props.agentBridge?.getEnvironmentIntegrity?.() ??
        Promise.resolve(undefined),
    ]);
    return JSON.stringify(
      redact({
        generatedAt: new Date().toISOString(),
        userAgent:
          typeof navigator === "undefined" ? undefined : navigator.userAgent,
        settings,
        storage,
        environment,
      }),
      null,
      2,
    );
  };

  const copyReport = async () => {
    setBusy(true);
    try {
      const report = await buildReport();
      if (!navigator.clipboard?.writeText)
        throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(report);
      setMessage(t("settings.feedback.copied"));
    } catch {
      setMessage(t("settings.feedback.copyFailed"));
    } finally {
      setBusy(false);
    }
  };

  const downloadReport = async () => {
    setBusy(true);
    try {
      const report = await buildReport();
      const blob = new Blob([report], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "kiss-worker-diagnostics.json";
      link.click();
      URL.revokeObjectURL(url);
      setMessage(t("settings.feedback.downloaded"));
    } catch {
      setMessage(t("settings.feedback.copyFailed"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      aria-labelledby="settings-feedback-title"
      class="settings-feedback-panel"
    >
      <div class="settings-feedback-panel__copy">
        <h3 id="settings-feedback-title">
          {t("settings.feedbackPanel.title")}
        </h3>
        <p>{t("settings.feedbackPanel.description")}</p>
      </div>
      <div class="settings-feedback-panel__actions">
        <button
          class="settings-action"
          disabled={busy()}
          type="button"
          onClick={() => void copyReport()}
        >
          {t("settings.feedback.copy")}
        </button>
        <button
          class="settings-action settings-action--primary"
          disabled={busy()}
          type="button"
          onClick={() => void downloadReport()}
        >
          {t("settings.feedback.download")}
        </button>
      </div>
      <Show when={message()}>
        {(current) => (
          <p class="settings-feedback-panel__status" role="status">
            {current()}
          </p>
        )}
      </Show>
    </section>
  );
}
