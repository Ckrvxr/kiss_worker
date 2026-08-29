import { createSignal, onCleanup, onMount, Show } from "solid-js";
import { HomeView, type FolderPicker } from "../features/home/HomeView";
import type { SessionRecord } from "../features/home/task-state";
import { DEFAULT_PROJECT_FOLDER } from "../features/home/task-state";
import { ConversationView } from "../features/conversation/ConversationView";
import { Sidebar } from "../features/shell/Sidebar";
import {
  defaultSettingsEntryId,
  findSettingsEntry,
} from "../features/settings/settings-data";
import {
  getStartupSessionPreference,
  resolveStartupRoute,
} from "../features/settings/settings-state";
import { SettingsView } from "../features/settings/SettingsView";
import { DevelopmentView } from "../features/shell/DevelopmentView";
import { createAppRouter } from "./app-router";
import { useI18n } from "../../i18n/i18n";
import type {
  AgentBridge,
  AgentModel,
  AgentModelCatalog,
  AgentSettings,
  ThinkingLevel,
} from "../../bridge/agent-contract";

type AppProps = {
  folderPicker?: FolderPicker;
  agentBridge: AgentBridge;
  initialSettings?: AgentSettings;
};

const WINDOW_DRAG_HEIGHT = 44;

function isWindowMoveExcludedTarget(target: EventTarget | null): boolean {
  return (
    target instanceof Element &&
    Boolean(
      target.closest(
        "button, input, textarea, select, a, [role='button'], [contenteditable='true'], .sidebar__resizer, .context-menu",
      ),
    )
  );
}

function isMacOSPlatform(): boolean {
  if (typeof navigator === "undefined") return false;
  return (
    /Mac/i.test(navigator.platform) ||
    /Macintosh|Mac OS X/i.test(navigator.userAgent)
  );
}

export function App(props: AppProps) {
  const { t } = useI18n();
  const router = createAppRouter();
  const [sessions, setSessions] = createSignal<SessionRecord[]>([]);
  const [sessionsLoaded, setSessionsLoaded] = createSignal(false);
  const [newSessionFolder, setNewSessionFolder] = createSignal(
    DEFAULT_PROJECT_FOLDER,
  );
  const [storageError, setStorageError] = createSignal<string>();
  const [modelCatalog, setModelCatalog] = createSignal<AgentModelCatalog>({
    providers: [],
    providerPresets: [],
    models: [],
    availableModels: [],
  });
  const [selectedModelKey, setSelectedModelKey] = createSignal<string>();
  const [thinkingLevel, setThinkingLevel] =
    createSignal<ThinkingLevel>("medium");
  const [startupRestoreSessionId, setStartupRestoreSessionId] =
    createSignal<string>();
  const [startupSessionDecisionPending, setStartupSessionDecisionPending] =
    createSignal(true);
  const initialRoute = router.route();

  const navigateFromUser = (
    route: Parameters<typeof router.navigate>[0],
    mode: Parameters<typeof router.navigate>[1] = "push",
  ) => {
    setStartupSessionDecisionPending(false);
    router.navigate(route, mode);
  };

  const modelKey = (model: AgentModel) =>
    `${model.providerId ?? model.provider}:${model.id}`;
  const selectedModel = () =>
    modelCatalog().availableModels.find(
      (model) => modelKey(model) === selectedModelKey(),
    );
  const applyModelCatalog = (catalog: AgentModelCatalog) => {
    const previousKey = selectedModelKey();
    setModelCatalog(catalog);
    const current = catalog.availableModels.find(
      (model) => modelKey(model) === selectedModelKey(),
    );
    const next = current ?? catalog.availableModels[0];
    setSelectedModelKey(next ? modelKey(next) : undefined);
    if (next?.reasoning && next.thinkingLevels.length > 0) {
      setThinkingLevel((level) =>
        previousKey === modelKey(next) && next.thinkingLevels.includes(level)
          ? level
          : next.thinkingLevels.includes(next.defaultThinking)
            ? next.defaultThinking
            : next.thinkingLevels[0],
      );
    }
  };
  const chooseModel = (model: AgentModel) => {
    setSelectedModelKey(modelKey(model));
    if (model.reasoning && model.thinkingLevels.length > 0) {
      setThinkingLevel(
        model.thinkingLevels.includes(model.defaultThinking)
          ? model.defaultThinking
          : model.thinkingLevels[0],
      );
    }
  };

  const suppressUnboundContextMenu = (event: MouseEvent) => {
    if (!event.defaultPrevented) event.preventDefault();
  };

  const beginWindowMove = (event: PointerEvent) => {
    if (
      event.button !== 0 ||
      event.clientY > WINDOW_DRAG_HEIGHT ||
      isWindowMoveExcludedTarget(event.target)
    ) {
      return;
    }

    void window.nativeShell?.beginWindowMove?.();
  };

  onCleanup(router.dispose);

  const rememberSession = (session: SessionRecord) => {
    setSessions((currentSessions) => [
      session,
      ...currentSessions.filter(
        (currentSession) => currentSession.id !== session.id,
      ),
    ]);
  };

  const openSession = async (session: SessionRecord) => {
    try {
      rememberSession(session);
      await props.agentBridge.saveSession(session);
      setStorageError(undefined);
      setNewSessionFolder(session.folderPath);
      navigateFromUser({ name: "conversation", sessionId: session.id });
    } catch (error: unknown) {
      setStorageError(
        t("app.sessionSaveFailed", {
          error: error instanceof Error ? error.message : String(error),
        }),
      );
    }
  };

  const openPersistedSession = (session: SessionRecord) => {
    navigateFromUser({ name: "conversation", sessionId: session.id });
  };

  onMount(() => {
    void props.agentBridge
      .suggestNewSessionFolder()
      .then(setNewSessionFolder)
      .catch(() => undefined);
    void props.agentBridge
      .listSessions()
      .then((loadedSessions) => {
        setSessions(loadedSessions);
        setStorageError(undefined);

        if (
          initialRoute.name === "home" &&
          router.route().name === "home" &&
          startupSessionDecisionPending()
        ) {
          const startupRoute = resolveStartupRoute(
            getStartupSessionPreference(props.initialSettings),
            loadedSessions,
          );
          if (startupRoute.name === "conversation") {
            setStartupRestoreSessionId(startupRoute.sessionId);
            router.navigate(startupRoute, "replace");
          }
        }
      })
      .catch((error: unknown) => {
        setStorageError(
          t("app.sessionLoadFailed", {
            error: error instanceof Error ? error.message : String(error),
          }),
        );
      })
      .finally(() => {
        setSessionsLoaded(true);
        setStartupSessionDecisionPending(false);
      });
    if (props.agentBridge.getModelCatalog) {
      void props.agentBridge
        .getModelCatalog()
        .then(applyModelCatalog)
        .catch(() => undefined);
    }
    if (props.agentBridge.subscribeModelCatalog) {
      const unsub = props.agentBridge.subscribeModelCatalog(applyModelCatalog);
      onCleanup(unsub);
    }
  });

  const goHome = () => navigateFromUser({ name: "home" }, "replace");

  const handleStartupSessionUnavailable = (sessionId: string) => {
    if (startupRestoreSessionId() !== sessionId) return false;
    setStartupRestoreSessionId(undefined);
    goHome();
    return true;
  };

  const deleteSession = async (session: SessionRecord) => {
    const currentSessions = sessions();
    const targetIndex = currentSessions.findIndex(
      (currentSession) => currentSession.id === session.id,
    );
    if (targetIndex < 0) return;

    const route = router.route();
    const isActiveSession =
      route.name === "conversation" && route.sessionId === session.id;
    const nextSession =
      currentSessions[targetIndex + 1] ?? currentSessions[targetIndex - 1];

    try {
      await props.agentBridge.deleteSession(session.id);
      setSessions((remainingSessions) =>
        remainingSessions.filter(
          (remainingSession) => remainingSession.id !== session.id,
        ),
      );
      setStorageError(undefined);
      void props.agentBridge
        .suggestNewSessionFolder()
        .then(setNewSessionFolder)
        .catch(() => undefined);

      if (!isActiveSession) return;
      if (nextSession) {
        navigateFromUser(
          { name: "conversation", sessionId: nextSession.id },
          "replace",
        );
      } else {
        goHome();
      }
    } catch (error: unknown) {
      setStorageError(
        t("app.sessionDeleteFailed", {
          error: error instanceof Error ? error.message : String(error),
        }),
      );
      throw error;
    }
  };

  const goSettings = () =>
    navigateFromUser({ name: "settings", entryId: defaultSettingsEntryId });

  const openDevelopmentPage = (page: "scheduled" | "plugins") =>
    navigateFromUser({ name: "development", page });

  const openSettingsEntry = (entryId: string) =>
    navigateFromUser({ name: "settings", entryId });

  const activeSession = () => {
    const route = router.route();
    if (route.name !== "conversation") return null;
    return sessions().find((session) => session.id === route.sessionId) ?? null;
  };

  const activeSessionId = () => {
    const route = router.route();
    return route.name === "conversation" ? route.sessionId : undefined;
  };

  const activeSettingsEntryId = () => {
    const route = router.route();
    if (route.name !== "settings") return defaultSettingsEntryId;
    return findSettingsEntry(route.entryId)
      ? route.entryId
      : defaultSettingsEntryId;
  };

  const activePage = () => {
    const route = router.route();
    if (route.name === "settings") return "settings" as const;
    if (route.name === "development") return route.page;
    return undefined;
  };

  const developmentPage = () => {
    const route = router.route();
    return route.name === "development" ? route.page : undefined;
  };

  return (
    <div
      class={`app-shell${isMacOSPlatform() ? " app-shell--macos" : ""}`}
      onContextMenu={suppressUnboundContextMenu}
      onPointerDown={beginWindowMove}
    >
      <Sidebar
        sessions={sessions()}
        activeSessionId={activeSessionId()}
        activePage={activePage()}
        onSessionSelect={openPersistedSession}
        onSessionDelete={deleteSession}
        onNewChat={goHome}
        onScheduled={() => openDevelopmentPage("scheduled")}
        onCombos={() => openDevelopmentPage("plugins")}
        onSettings={goSettings}
      />
      <div class="app-shell__main">
        <Show when={storageError()}>
          {(message) => (
            <p class="app-shell__storage-error" role="alert">
              {message()}
            </p>
          )}
        </Show>
        <Show when={router.route().name === "home"}>
          <HomeView
            initialFolder={newSessionFolder()}
            modelCatalog={modelCatalog()}
            picker={props.folderPicker}
            selectedModel={selectedModel()}
            thinkingLevel={thinkingLevel()}
            onModelChange={chooseModel}
            onThinkingChange={setThinkingLevel}
            onSessionCreated={openSession}
          />
        </Show>
        <Show when={router.route().name === "settings"}>
          <SettingsView
            entryId={activeSettingsEntryId()}
            agentBridge={props.agentBridge}
            onModelCatalogChange={applyModelCatalog}
            onEntrySelect={openSettingsEntry}
          />
        </Show>
        <Show when={developmentPage()}>
          {(page) => <DevelopmentView page={page()} />}
        </Show>
        <Show
          when={router.route().name === "conversation" && activeSession()}
          keyed
        >
          {(session) => (
            <ConversationView
              session={session}
              agentBridge={props.agentBridge}
              models={modelCatalog().availableModels}
              selectedModel={selectedModel()}
              thinkingLevel={thinkingLevel()}
              onModelChange={chooseModel}
              onThinkingChange={setThinkingLevel}
              onOpenFailed={handleStartupSessionUnavailable}
            />
          )}
        </Show>
        <Show
          when={
            router.route().name === "conversation" &&
            sessionsLoaded() &&
            !activeSession()
          }
        >
          <main class="conversation-view conversation-view--unavailable">
            <h1>{t("app.conversationUnavailable")}</h1>
            <p>{t("app.sessionNotInIndex")}</p>
            <button type="button" onClick={goHome}>
              {t("app.backToHome")}
            </button>
          </main>
        </Show>
      </div>
    </div>
  );
}
