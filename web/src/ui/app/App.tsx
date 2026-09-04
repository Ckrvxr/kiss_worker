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
import { ScheduledView } from "../features/scheduled/ScheduledView";
import { CapabilitiesView } from "../features/capabilities/CapabilitiesView";
import { StatisticsView } from "../features/statistics/StatisticsView";
import { createAppRouter } from "./app-router";
import { useI18n } from "../../i18n/i18n";
import { resolveThemeSelection, type ThemeSelection } from "../theme/theme";
import type {
  AgentClient,
  AgentModel,
  AgentModelCatalog,
  AgentSessionRecord,
  AgentSettings,
  ThinkingLevel,
} from "../../client/agent-contract";

type AppProps = {
  folderPicker?: FolderPicker;
  agentBridge: AgentClient;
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
  const [settings, setSettings] = createSignal<AgentSettings>(
    props.initialSettings ?? {},
  );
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
  const attentionClearTimers = new Map<string, ReturnType<typeof setTimeout>>();
  const initialRoute = router.route();

  const currentActiveSessionId = () => {
    const route = router.route();
    return route.name === "conversation" ? route.sessionId : undefined;
  };

  const attentionIsUnread = (session: AgentSessionRecord) =>
    session.attentionState !== undefined && session.attentionState !== "none";

  const clearAttentionTimer = (sessionId: string) => {
    const timer = attentionClearTimers.get(sessionId);
    if (timer !== undefined) {
      clearTimeout(timer);
      attentionClearTimers.delete(sessionId);
    }
  };

  const clearSessionAttention = (session: AgentSessionRecord) => {
    clearAttentionTimer(session.id);
    if (!attentionIsUnread(session)) return;

    setSessions((currentSessions) =>
      currentSessions.map((currentSession) => {
        if (
          currentSession.id !== session.id ||
          currentSession.attentionState !== session.attentionState ||
          currentSession.attentionTurnId !== session.attentionTurnId
        ) {
          return currentSession;
        }
        const { attentionTurnId: _attentionTurnId, ...withoutTurn } =
          currentSession;
        return { ...withoutTurn, attentionState: "none" };
      }),
    );
    if (props.agentBridge.markSessionRead) {
      void props.agentBridge
        .markSessionRead({
          sessionId: session.id,
          ...(session.attentionTurnId
            ? { turnId: session.attentionTurnId }
            : {}),
        })
        .catch(() => undefined);
    }
  };

  const scheduleAttentionClear = (session: AgentSessionRecord) => {
    clearAttentionTimer(session.id);
    if (
      !attentionIsUnread(session) ||
      currentActiveSessionId() !== session.id
    ) {
      return;
    }
    attentionClearTimers.set(
      session.id,
      setTimeout(() => clearSessionAttention(session), 3_000),
    );
  };

  const navigateFromUser = (
    route: Parameters<typeof router.navigate>[0],
    mode: Parameters<typeof router.navigate>[1] = "push",
  ) => {
    const currentId = currentActiveSessionId();
    if (currentId) {
      const current = sessions().find((session) => session.id === currentId);
      if (current) clearSessionAttention(current);
    }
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
    clearSessionAttention(session);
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
        let effectiveSessions = loadedSessions;
        setSessions((currentSessions) => {
          const currentById = new Map(
            currentSessions.map((session) => [session.id, session]),
          );
          const loadedIds = new Set(
            loadedSessions.map((session) => session.id),
          );
          effectiveSessions = [
            ...loadedSessions.map((session) => {
              const live = currentById.get(session.id);
              if (!live) return session;
              return {
                ...session,
                ...live,
                prompt: live.prompt || session.prompt,
                folderPath: live.folderPath || session.folderPath,
              };
            }),
            ...currentSessions.filter((session) => !loadedIds.has(session.id)),
          ];
          return effectiveSessions;
        });
        setStorageError(undefined);

        const currentRoute = router.route();
        if (currentRoute.name === "conversation") {
          const currentSession = effectiveSessions.find(
            (session) => session.id === currentRoute.sessionId,
          );
          if (currentSession) clearSessionAttention(currentSession);
        }

        if (
          initialRoute.name === "home" &&
          router.route().name === "home" &&
          startupSessionDecisionPending()
        ) {
          const startupRoute = resolveStartupRoute(
            getStartupSessionPreference(props.initialSettings),
            effectiveSessions,
          );
          if (startupRoute.name === "conversation") {
            setStartupRestoreSessionId(startupRoute.sessionId);
            const startupSession = effectiveSessions.find(
              (session) => session.id === startupRoute.sessionId,
            );
            if (startupSession) clearSessionAttention(startupSession);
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
    if (props.agentBridge.subscribeSessionUpdates) {
      const unsubscribe = props.agentBridge.subscribeSessionUpdates(
        (updated) => {
          let effective = updated;
          setSessions((currentSessions) => {
            const existing = currentSessions.find(
              (session) => session.id === updated.id,
            );
            if (!existing) {
              return [updated, ...currentSessions];
            }
            effective = {
              ...existing,
              ...updated,
              prompt: existing.prompt || updated.prompt,
              folderPath: updated.folderPath || existing.folderPath,
            };
            return currentSessions.map((session) =>
              session.id === updated.id ? effective : session,
            );
          });
          if (effective.attentionState === "none") {
            clearAttentionTimer(effective.id);
          } else {
            scheduleAttentionClear(effective);
          }
        },
      );
      onCleanup(unsubscribe);
    }
    onCleanup(() => {
      for (const sessionId of attentionClearTimers.keys()) {
        clearAttentionTimer(sessionId);
      }
    });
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

  const openDevelopmentPage = (page: "scheduled" | "statistics") =>
    navigateFromUser({ name: "development", page });

  const openCapabilities = () => navigateFromUser({ name: "capabilities" });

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

  const activeConversationSessionId = () => {
    const sessionId = activeSessionId();
    return sessionId && sessions().some((session) => session.id === sessionId)
      ? sessionId
      : undefined;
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
    if (route.name === "capabilities") return "capabilities" as const;
    if (route.name === "development") return route.page;
    return undefined;
  };

  const developmentPage = () => {
    const route = router.route();
    return route.name === "development" ? route.page : undefined;
  };

  const capabilitiesPage = () => router.route().name === "capabilities";

  const themePreference = (): ThemeSelection => {
    const value = settings().theme;
    if (value === "system" || value === "跟随系统") return "system";
    if (value === "creamGreen" || value === "奶油绿") return "creamGreen";
    return typeof value === "string" ? (value as ThemeSelection) : "creamGreen";
  };

  const prefersDarkColorScheme = () =>
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-color-scheme: dark)").matches;
  const resolvedTheme = () =>
    resolveThemeSelection(themePreference(), prefersDarkColorScheme());

  const animationsEnabled = () => settings().animations !== false;
  const settingsChanged = (next: AgentSettings) => {
    setSettings({ ...next });
    void window.nativeShell?.setLaunchAtLogin?.(
      next["launch-at-login"] === true,
    );
    void window.nativeShell?.setTrayVisible?.(next["tray-icon"] !== false);
    void window.nativeShell?.setTrayPreviewEnabled?.(
      next["tray-preview"] !== false,
    );
  };

  onMount(() => {
    if (
      props.initialSettings !== undefined ||
      !props.agentBridge.loadSettings
    ) {
      return;
    }
    void props.agentBridge
      .loadSettings()
      .then((loaded) => setSettings(loaded))
      .catch(() => undefined);
  });

  return (
    <div
      class={`app-shell${isMacOSPlatform() ? " app-shell--macos" : ""}${animationsEnabled() ? "" : " app-shell--no-animations"}`}
      data-theme={themePreference()}
      data-palette={resolvedTheme().palette}
      data-color-mode={
        themePreference() === "system" ? "system" : resolvedTheme().mode
      }
      onContextMenu={suppressUnboundContextMenu}
      onPointerDown={beginWindowMove}
    >
      <Sidebar
        sessions={sessions()}
        activeSessionId={activeSessionId()}
        activePage={activePage()}
        onSessionSelect={openPersistedSession}
        onSessionDelete={deleteSession}
        settings={settings()}
        onNewChat={goHome}
        onScheduled={() => openDevelopmentPage("scheduled")}
        onCapabilities={openCapabilities}
        onStatistics={() => openDevelopmentPage("statistics")}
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
            showTips={settings()["show-tips"] !== false}
            showSmartSuggestions={settings()["smart-suggestions"] !== false}
            showWelcomeMessage={settings()["welcome-message"] !== false}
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
            onSettingsChange={settingsChanged}
          />
        </Show>
        <Show when={capabilitiesPage()}>
          <CapabilitiesView agentBridge={props.agentBridge} />
        </Show>
        <Show when={developmentPage() === "scheduled"}>
          <ScheduledView agentBridge={props.agentBridge} />
        </Show>
        <Show when={developmentPage() === "statistics"}>
          <StatisticsView
            agentBridge={props.agentBridge}
            settings={settings()}
          />
        </Show>
        <Show when={activeConversationSessionId()} keyed>
          {(sessionId) => {
            const session = sessions().find(
              (currentSession) => currentSession.id === sessionId,
            );
            return session ? (
              <ConversationView
                session={session}
                agentBridge={props.agentBridge}
                models={modelCatalog().availableModels}
                providers={modelCatalog().providers}
                selectedModel={selectedModel()}
                thinkingLevel={thinkingLevel()}
                settings={settings()}
                onModelChange={chooseModel}
                onThinkingChange={setThinkingLevel}
                onOpenFailed={handleStartupSessionUnavailable}
              />
            ) : null;
          }}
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
