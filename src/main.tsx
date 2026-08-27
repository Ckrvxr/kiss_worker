import { render } from "solid-js/web";
import { createRuntimeAgentBridge } from "./bridge/agent-bridge";
import { createE2EAgentBridge } from "./bridge/e2e-agent-bridge";
import { App } from "./ui/app/App";
import "./ui/styles/global.css";

const bridgePromise =
  import.meta.env.DEV && window.location.pathname === "/e2e.html"
    ? Promise.resolve(createE2EAgentBridge())
    : createRuntimeAgentBridge();

void bridgePromise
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
