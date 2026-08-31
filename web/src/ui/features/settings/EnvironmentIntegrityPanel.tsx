import { For, Show, createSignal, onMount } from "solid-js";
import type {
  AgentClient,
  EnvironmentCheckId,
  EnvironmentCheckResult,
} from "../../../client/agent-contract";
import { useI18n } from "../../../i18n/i18n";

type CheckState = "checking" | "ready" | "error";

const CHECKS: readonly {
  id: EnvironmentCheckId;
  labelKey: string;
}[] = [
  { id: "node", labelKey: "settings.environmentIntegrity.tool.node" },
  { id: "pi", labelKey: "settings.environmentIntegrity.tool.pi" },
  { id: "rg", labelKey: "settings.environmentIntegrity.tool.rg" },
  { id: "fd", labelKey: "settings.environmentIntegrity.tool.fd" },
];

const reasonKey = (
  result: Extract<EnvironmentCheckResult, { status: "invalid" }>,
) => `settings.environmentIntegrity.reason.${result.reasonCode}`;

export function EnvironmentIntegrityPanel(props: {
  agentBridge?: AgentClient;
}) {
  const { t } = useI18n();
  const [state, setState] = createSignal<CheckState>("checking");
  const [results, setResults] = createSignal<EnvironmentCheckResult[]>([]);
  let checkSequence = 0;

  const check = async () => {
    const sequence = ++checkSequence;
    setState("checking");
    setResults([]);

    try {
      if (!props.agentBridge?.getEnvironmentIntegrity) {
        throw new Error("Environment integrity bridge is unavailable");
      }
      const response = await props.agentBridge.getEnvironmentIntegrity();
      if (sequence !== checkSequence) return;
      setResults(response.items);
      setState("ready");
    } catch {
      if (sequence !== checkSequence) return;
      setState("error");
    }
  };

  onMount(() => void check());

  const resultFor = (id: EnvironmentCheckId) =>
    results().find((result) => result.id === id);

  const itemStatusLabel = (result: EnvironmentCheckResult | undefined) => {
    if (result?.status === "available") {
      return t("settings.environmentIntegrity.available");
    }
    if (result?.status === "invalid") {
      return t("settings.environmentIntegrity.invalid");
    }
    return state() === "error"
      ? t("settings.environmentIntegrity.notAvailable")
      : t("settings.environmentIntegrity.checking");
  };

  const itemStatusClass = (result: EnvironmentCheckResult | undefined) =>
    result?.status ?? (state() === "error" ? "error" : "checking");

  return (
    <section
      aria-busy={state() === "checking"}
      aria-labelledby="environment-integrity-panel-title"
      class="environment-integrity"
    >
      <div class="environment-integrity__toolbar">
        <div>
          <h3 id="environment-integrity-panel-title">
            {t("settings.environmentIntegrity.panelTitle")}
          </h3>
          <p>{t("settings.environmentIntegrity.panelDescription")}</p>
        </div>
        <button
          class="settings-action"
          disabled={state() === "checking"}
          type="button"
          onClick={() => void check()}
        >
          {t("settings.environmentIntegrity.retry")}
        </button>
      </div>

      <p aria-live="polite" class="sr-only" role="status">
        {state() === "checking"
          ? t("settings.environmentIntegrity.checking")
          : state() === "error"
            ? t("settings.environmentIntegrity.requestFailed")
            : t("settings.environmentIntegrity.completed")}
      </p>

      <Show when={state() === "error"}>
        <p class="environment-integrity__error" role="alert">
          {t("settings.environmentIntegrity.requestFailedDescription")}
        </p>
      </Show>

      <ul
        aria-label={t("settings.environmentIntegrity.results")}
        class="environment-integrity__list"
      >
        <For each={CHECKS}>
          {(checkDefinition) => {
            const result = () => resultFor(checkDefinition.id);
            const invalidReason = () => {
              const current = result();
              return current?.status === "invalid" ? t(reasonKey(current)) : "";
            };
            return (
              <li class="environment-integrity__item">
                <div class="environment-integrity__tool">
                  <strong>{t(checkDefinition.labelKey)}</strong>
                  <Show when={result()?.version}>
                    {(version) => (
                      <span class="environment-integrity__version">
                        {version()}
                      </span>
                    )}
                  </Show>
                </div>
                <div class="environment-integrity__result">
                  <span
                    class={`environment-integrity__badge environment-integrity__badge--${itemStatusClass(result())}`}
                  >
                    {itemStatusLabel(result())}
                  </span>
                  <Show when={result()?.status === "invalid"}>
                    <span class="environment-integrity__reason">
                      {invalidReason()}
                    </span>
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
