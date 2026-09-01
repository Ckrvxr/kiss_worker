import { Show, createSignal, onMount } from "solid-js";
import type {
  AgentClient,
  EnvironmentMaintenanceStatus,
} from "../../../client/agent-contract";
import { useI18n } from "../../../i18n/i18n";

type MaintenanceState = "loading" | "ready" | "error";

export function MigrationRepairPanel(props: { agentBridge?: AgentClient }) {
  const { t } = useI18n();
  const [state, setState] = createSignal<MaintenanceState>("loading");
  const [result, setResult] = createSignal<EnvironmentMaintenanceStatus>();

  const check = async () => {
    setState("loading");
    try {
      if (!props.agentBridge?.getEnvironmentMaintenance) {
        throw new Error("Environment maintenance bridge is unavailable");
      }
      setResult(await props.agentBridge.getEnvironmentMaintenance());
      setState("ready");
    } catch {
      setState("error");
    }
  };

  const repair = async () => {
    setState("loading");
    try {
      if (!props.agentBridge?.repairEnvironment) {
        throw new Error("Environment repair bridge is unavailable");
      }
      setResult(await props.agentBridge.repairEnvironment());
      setState("ready");
    } catch {
      setState("error");
    }
  };

  onMount(() => void check());

  return (
    <section
      aria-busy={state() === "loading"}
      aria-labelledby="settings-maintenance-title"
      class="settings-maintenance"
    >
      <div class="settings-maintenance__toolbar">
        <div>
          <h3 id="settings-maintenance-title">
            {t("settings.maintenance.title")}
          </h3>
          <p>{t("settings.maintenance.description")}</p>
        </div>
        <div class="settings-maintenance__actions">
          <button
            class="settings-action"
            disabled={state() === "loading"}
            type="button"
            onClick={() => void check()}
          >
            {t("settings.maintenance.check")}
          </button>
          <button
            class="settings-action settings-action--primary"
            disabled={state() === "loading"}
            type="button"
            onClick={() => void repair()}
          >
            {t("settings.maintenance.repair")}
          </button>
        </div>
      </div>

      <Show when={state() === "error"}>
        <p class="settings-maintenance__error" role="alert">
          {t("settings.maintenance.requestFailed")}
        </p>
      </Show>
      <Show when={result()}>
        {(current) => (
          <dl class="settings-maintenance__facts">
            <div>
              <dt>{t("settings.maintenance.schema")}</dt>
              <dd>
                {current().schemaVersion} / {current().expectedSchemaVersion}
              </dd>
            </div>
            <div>
              <dt>{t("settings.maintenance.integrity")}</dt>
              <dd>
                {t(`settings.maintenance.integrity.${current().integrity}`)}
              </dd>
            </div>
            <div>
              <dt>{t("settings.maintenance.status")}</dt>
              <dd>{t(`settings.maintenance.status.${current().status}`)}</dd>
            </div>
          </dl>
        )}
      </Show>
      <p class="settings-maintenance__note">{t("settings.maintenance.note")}</p>
    </section>
  );
}
