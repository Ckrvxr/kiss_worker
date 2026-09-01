import { Show, createSignal, onMount } from "solid-js";
import type {
  AgentClient,
  ReverseProxyStatus,
} from "../../../client/agent-contract";
import { useI18n } from "../../../i18n/i18n";

export function ReverseProxyPanel(props: { agentBridge?: AgentClient }) {
  const { t } = useI18n();
  const [loading, setLoading] = createSignal(true);
  const [result, setResult] = createSignal<ReverseProxyStatus>();
  const [error, setError] = createSignal(false);

  const check = async () => {
    setLoading(true);
    try {
      if (!props.agentBridge?.getReverseProxyStatus) {
        throw new Error("Reverse proxy bridge is unavailable");
      }
      setResult(await props.agentBridge.getReverseProxyStatus());
      setError(false);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  };

  onMount(() => void check());

  return (
    <section aria-busy={loading()} class="settings-reverse-proxy">
      <div class="settings-reverse-proxy__toolbar">
        <div>
          <h3>{t("settings.reverseProxy.title")}</h3>
          <p>{t("settings.reverseProxy.description")}</p>
        </div>
        <button
          class="settings-action"
          disabled={loading()}
          type="button"
          onClick={() => void check()}
        >
          {t("settings.reverseProxy.check")}
        </button>
      </div>
      <Show when={error()}>
        <p class="settings-reverse-proxy__error" role="alert">
          {t("settings.reverseProxy.requestFailed")}
        </p>
      </Show>
      <Show when={result()}>
        {(current) => (
          <div class="settings-reverse-proxy__status">
            <div>
              <span>{t("settings.reverseProxy.address")}</span>
              <code>{current().url}</code>
            </div>
            <div>
              <span>{t("settings.reverseProxy.listener")}</span>
              <strong>
                {current().listening
                  ? t("settings.reverseProxy.listening")
                  : current().enabled
                    ? t("settings.reverseProxy.notListening")
                    : t("settings.reverseProxy.disabled")}
              </strong>
            </div>
          </div>
        )}
      </Show>
    </section>
  );
}
