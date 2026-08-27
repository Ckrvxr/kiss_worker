import { render } from "solid-js/web";
import { createRuntimeAgentBridge } from "./bridge/agent-bridge";
import { App } from "./ui/app/App";
import "./ui/styles/global.css";

void createRuntimeAgentBridge()
  .then((agentBridge) => {
    const folderPicker = agentBridge.pickProjectDirectory
      ? { pick: () => agentBridge.pickProjectDirectory!() }
      : undefined;
    render(
      () => <App agentBridge={agentBridge} folderPicker={folderPicker} />,
      document.getElementById("app")!,
    );
  })
  .catch((error: unknown) => {
    const root = document.getElementById("app");
    if (!root) return;
    root.textContent = "Kiss Worker requires the native Qt host.";
    root.setAttribute("role", "alert");
    console.error(error);
  });
