import { render } from "solid-js/web";
import { createRuntimeAgentClient } from "./client/runtime-agent-client";
import { createE2EAgentClient } from "./client/e2e-agent-client";
import { App } from "./ui/app/App";
import { createI18nStore, I18nProvider } from "./i18n/i18n";
import {
  getPersistedLocalePreference,
  getStartupWindowModePreference,
} from "./ui/features/settings/settings-state";
import "./ui/styles/global.css";
import "./ui/styles/theme.css";
import "./ui/styles/design-system.css";

const bridgePromise =
  import.meta.env.DEV && window.location.pathname === "/e2e.html"
    ? Promise.resolve(createE2EAgentClient())
    : createRuntimeAgentClient();

void bridgePromise
  .then(async (agentBridge) => {
    const persistedSettings = agentBridge.loadSettings
      ? await agentBridge.loadSettings().catch(() => undefined)
      : undefined;
    const startupWindowMode = getStartupWindowModePreference(persistedSettings);
    try {
      await window.nativeShell?.applyStartupWindowMode?.(startupWindowMode);
      await window.nativeShell?.setLaunchAtLogin?.(
        persistedSettings?.["launch-at-login"] === true,
      );
      await window.nativeShell?.setTrayVisible?.(
        persistedSettings?.["tray-icon"] !== false,
      );
      await window.nativeShell?.setTrayPreviewEnabled?.(
        persistedSettings?.["tray-preview"] !== false,
      );
    } catch {
      // A web-only or older native host can ignore the window preference.
    }
    const hasNativeFolderPicker =
      typeof window.nativeShell?.pickProjectDirectory === "function";
    const folderPicker =
      agentBridge.pickProjectDirectory &&
      (hasNativeFolderPicker || window.location.pathname === "/e2e.html")
        ? { pick: () => agentBridge.pickProjectDirectory!() }
        : undefined;
    render(
      () => (
        <I18nProvider
          initialPreference={getPersistedLocalePreference(persistedSettings)}
        >
          <App
            agentBridge={agentBridge}
            folderPicker={folderPicker}
            initialSettings={persistedSettings}
          />
        </I18nProvider>
      ),
      document.getElementById("app")!,
    );
  })
  .catch((error: unknown) => {
    const root = document.getElementById("app");
    if (!root) return;
    root.textContent = createI18nStore().t("app.nativeHostRequired");
    root.setAttribute("role", "alert");
    console.error(error);
  });

if ("serviceWorker" in navigator) {
  void navigator.serviceWorker.register("/sw.js").catch(() => undefined);
}
