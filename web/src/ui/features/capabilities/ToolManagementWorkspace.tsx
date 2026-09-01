import { Match, Switch, createSignal } from "solid-js";
import type { AgentClient } from "../../../client/agent-contract";
import { useI18n } from "../../../i18n/i18n";
import { Icon } from "../../components/Icon";
import { McpManagementPanel } from "./McpManagementPanel";
import { ToolManagementPanel } from "./ToolManagementPanel";

export type ToolManagementWorkspaceProps = {
  agentBridge?: AgentClient;
};

type ToolWorkspaceTab = "internal" | "mcp";

export function ToolManagementWorkspace(props: ToolManagementWorkspaceProps) {
  const { t } = useI18n();
  const [activeTab, setActiveTab] = createSignal<ToolWorkspaceTab>("internal");

  return (
    <div class="capability-tools-workspace">
      <nav
        class="capability-tools-subtabs"
        aria-label={t("capabilities.tools.navigation")}
      >
        <button
          class="capability-tools-subtab"
          classList={{
            "capability-tools-subtab--active": activeTab() === "internal",
          }}
          aria-selected={activeTab() === "internal"}
          role="tab"
          type="button"
          onClick={() => setActiveTab("internal")}
        >
          <Icon name="terminal" size={15} />
          <span>{t("capabilities.tools.internalTab")}</span>
        </button>
        <button
          class="capability-tools-subtab"
          classList={{
            "capability-tools-subtab--active": activeTab() === "mcp",
          }}
          aria-selected={activeTab() === "mcp"}
          role="tab"
          type="button"
          onClick={() => setActiveTab("mcp")}
        >
          <Icon name="tool" size={15} />
          <span>{t("capabilities.tools.mcpTab")}</span>
        </button>
      </nav>
      <Switch>
        <Match when={activeTab() === "internal"}>
          <ToolManagementPanel agentBridge={props.agentBridge} />
        </Match>
        <Match when={activeTab() === "mcp"}>
          <McpManagementPanel agentBridge={props.agentBridge} />
        </Match>
      </Switch>
    </div>
  );
}
