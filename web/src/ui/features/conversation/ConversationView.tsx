import {
  Index,
  Show,
  createEffect,
  createSignal,
  onCleanup,
  onMount,
} from "solid-js";
import {
  TaskComposer,
  type ComposerSubmission,
} from "../../components/TaskComposer";
import { ConversationMessageCard } from "./ConversationMessageCard";
import { ConversationQueuePanel } from "./ConversationQueuePanel";
import {
  appendLiveTurn,
  createConversationFromHistory,
  createConversationStreamState,
  createLiveConversation,
  interruptActiveTurn,
  removeLiveTurn,
  reduceConversationEvent,
  toggleExecutionProcess,
  type ConversationStreamLabels,
  type ConversationStreamState,
} from "./conversation-state";
import {
  buildConversationTimeline,
  type ConversationTimelineItem,
} from "./conversation-time";
import type { SessionRecord } from "../home/task-state";
import type {
  AgentClient,
  AgentEvent,
  AgentModel,
  AgentProvider,
  AgentSettings,
  SessionPromptQueueItem,
  ThinkingLevel,
} from "../../../client/agent-contract";
import { useI18n } from "../../../i18n/i18n";

export type ConversationViewProps = {
  session: SessionRecord;
  agentBridge: AgentClient;
  models?: AgentModel[];
  providers?: AgentProvider[];
  selectedModel?: AgentModel;
  thinkingLevel?: ThinkingLevel;
  onModelChange?: (model: AgentModel) => void;
  onThinkingChange?: (level: ThinkingLevel) => void;
  onOpenFailed?: (sessionId: string) => boolean;
  settings?: AgentSettings;
};

export function ConversationView(props: ConversationViewProps) {
  const { locale, t } = useI18n();
  const initialPrompt = () => props.session.prompt;
  const createTurnId = () => `turn-${crypto.randomUUID()}`;
  const initialTurnId = createTurnId();
  const initialMessages = initialPrompt().trim()
    ? createLiveConversation(initialPrompt(), props.session.id, initialTurnId)
    : [];
  const [streamState, setStreamState] = createSignal<ConversationStreamState>(
    createConversationStreamState(initialMessages),
  );
  const [liveSessionId, setLiveSessionId] = createSignal<string>();
  const [activeModel, setActiveModel] = createSignal(props.selectedModel);
  const [activeThinkingLevel, setActiveThinkingLevel] = createSignal(
    props.thinkingLevel,
  );
  const [queueItems, setQueueItems] = createSignal<SessionPromptQueueItem[]>(
    [],
  );
  const [pendingQueueItems, setPendingQueueItems] = createSignal<
    SessionPromptQueueItem[]
  >([]);
  const [deletingQueueTurnIds, setDeletingQueueTurnIds] = createSignal<
    ReadonlySet<string>
  >(new Set());
  const [queueError, setQueueError] = createSignal<string>();
  let messageList: HTMLElement | undefined;
  let messageObserver: MutationObserver | undefined;
  let followsLatestOutput = true;
  let scrollFrameId: number | undefined;
  let scrollFallbackQueued = false;
  let runtimeConfigurationLoaded = false;
  let modelUpdateSequence = 0;
  let thinkingUpdateSequence = 0;

  createEffect(() => {
    if (runtimeConfigurationLoaded) return;
    setActiveModel(props.selectedModel);
    setActiveThinkingLevel(props.thinkingLevel);
  });

  const updateScrollIntent = () => {
    if (!messageList) return;
    const distanceFromBottom =
      messageList.scrollHeight -
      messageList.scrollTop -
      messageList.clientHeight;
    followsLatestOutput = distanceFromBottom <= 96;
  };

  const scheduleScrollToLatest = () => {
    if (
      !messageList ||
      props.settings?.["auto-scroll"] === false ||
      !followsLatestOutput ||
      scrollFrameId !== undefined ||
      scrollFallbackQueued
    ) {
      return;
    }
    const scrollToLatest = () => {
      scrollFrameId = undefined;
      scrollFallbackQueued = false;
      if (!messageList || !followsLatestOutput) return;
      messageList.scrollTop = messageList.scrollHeight;
    };
    if (typeof requestAnimationFrame === "function") {
      scrollFrameId = requestAnimationFrame(scrollToLatest);
      return;
    }
    scrollFallbackQueued = true;
    queueMicrotask(scrollToLatest);
  };

  const toggleMessageExecution = (messageId: string, activityId?: string) => {
    setStreamState((current) => ({
      ...current,
      messages: current.messages.map((message) =>
        message.id !== messageId
          ? message
          : {
              ...message,
              ...(message.execution &&
              (!activityId || activityId === `${message.id}-activity-0`)
                ? { execution: toggleExecutionProcess(message.execution) }
                : {}),
              ...(activityId && message.turnItems
                ? {
                    turnItems: message.turnItems.map((item) =>
                      item.type === "activity" && item.id === activityId
                        ? {
                            ...item,
                            execution: toggleExecutionProcess(item.execution),
                          }
                        : item,
                    ),
                  }
                : {}),
            },
      ),
    }));
  };

  const streamLabels: ConversationStreamLabels = {
    thinking: t("conversation.piThinking"),
    stepRunning: t("conversation.stepRunning"),
    summary: (status, count) =>
      t(`conversation.executionSummary.${status}`, { count }),
  };

  const handleLiveEvent = (event: AgentEvent) => {
    const expectedSessionId = liveSessionId() ?? props.session.id;
    if (event.sessionId && event.sessionId !== expectedSessionId) {
      return;
    }
    if (event.type === "session_ready") return;
    setStreamState((current) =>
      reduceConversationEvent(current, event, streamLabels),
    );
  };

  const applyQueueItems = (items: SessionPromptQueueItem[]) => {
    setQueueItems(items);
    const receivedTurnIds = new Set(items.map((item) => item.turnId));
    setPendingQueueItems((pending) =>
      pending.filter((item) => !receivedTurnIds.has(item.turnId)),
    );
    setQueueError(undefined);
    const runningItems = items.filter((item) => item.status === "running");
    if (!runningItems.length) return;
    setStreamState((current) =>
      runningItems.reduce((state, item) => {
        if (
          state.messages.some(
            (message) =>
              message.role === "user" && message.turnId === item.turnId,
          )
        ) {
          return state;
        }
        return appendLiveTurn(
          state,
          item.message,
          `${props.session.id}-queued-${item.turnId}`,
          item.turnId,
        );
      }, current),
    );
  };

  const sendFollowUp = ({ prompt, mode = "queue" }: ComposerSubmission) => {
    const sessionId = liveSessionId();
    if (!sessionId) return;

    const turnId = createTurnId();
    const wasRunning = isConversationRunning();
    const dispatchMode = wasRunning ? mode : undefined;
    const optimisticallyDirect = !wasRunning || mode === "interrupt";
    if (wasRunning && mode === "queue") {
      const now = new Date().toISOString();
      setPendingQueueItems((pending) => [
        ...pending.filter((item) => item.turnId !== turnId),
        {
          sessionId: sessionId as SessionPromptQueueItem["sessionId"],
          turnId: turnId as SessionPromptQueueItem["turnId"],
          message: prompt,
          mode: "queue",
          status: "queued",
          createdAt: now,
          updatedAt: now,
        },
      ]);
    }
    if (!wasRunning) {
      setStreamState((current) =>
        appendLiveTurn(
          current,
          prompt,
          `${props.session.id}-queued-${turnId}`,
          turnId,
        ),
      );
    } else if (mode === "interrupt") {
      setStreamState((current) =>
        appendLiveTurn(
          interruptActiveTurn(current),
          prompt,
          `${props.session.id}-queued-${turnId}`,
          turnId,
        ),
      );
    }
    followsLatestOutput = true;
    const dispatchPrompt = async () => {
      const dispatch = await props.agentBridge.prompt({
        sessionId,
        message: prompt,
        turnId,
        ...(dispatchMode ? { mode: dispatchMode } : {}),
      });
      if (dispatch === "queued") {
        setStreamState((current) => removeLiveTurn(current, turnId));
      } else if (!optimisticallyDirect) {
        setPendingQueueItems((pending) =>
          pending.filter((item) => item.turnId !== turnId),
        );
        setStreamState((current) =>
          appendLiveTurn(
            current,
            prompt,
            `${props.session.id}-queued-${turnId}`,
            turnId,
          ),
        );
      }
    };
    void dispatchPrompt().catch((error: unknown) => {
      setPendingQueueItems((pending) =>
        pending.filter((item) => item.turnId !== turnId),
      );
      setQueueError(error instanceof Error ? error.message : String(error));
      handleLiveEvent({
        type: "agent_error",
        sessionId,
        turnId,
        messageId: `${props.session.id}-queued-${turnId}-assistant`,
        code: "BRIDGE_ERROR",
        message: error instanceof Error ? error.message : String(error),
      });
    });
  };

  const abortLiveSession = () => {
    const sessionId = liveSessionId();
    if (!sessionId) return;
    setStreamState((current) => interruptActiveTurn(current));
    void props.agentBridge.abort({ sessionId }).catch((error: unknown) => {
      handleLiveEvent({
        type: "agent_error",
        sessionId,
        turnId: streamState().activeTurnId ?? undefined,
        messageId: streamState().activeAssistantId ?? undefined,
        code: "ABORT_FAILED",
        message: error instanceof Error ? error.message : String(error),
      });
    });
  };

  let disposed = false;
  let unsubscribe: () => void = () => undefined;
  let unsubscribeQueue: () => void = () => undefined;
  let receivedQueueUpdate = false;

  const isConversationRunning = () =>
    conversationStatus() === "running" ||
    queueItems().some((item) => item.status === "running");

  const deleteQueueItem = (item: SessionPromptQueueItem) => {
    if (deletingQueueTurnIds().has(item.turnId)) return;
    setQueueError(undefined);
    setDeletingQueueTurnIds((pending) => new Set(pending).add(item.turnId));
    void props.agentBridge
      .deleteQueuedPrompt({ sessionId: item.sessionId, turnId: item.turnId })
      .catch((error: unknown) => {
        setQueueError(error instanceof Error ? error.message : String(error));
      })
      .finally(() => {
        setDeletingQueueTurnIds((pending) => {
          const next = new Set(pending);
          next.delete(item.turnId);
          return next;
        });
      });
  };

  onMount(() => {
    if (messageList && typeof MutationObserver === "function") {
      messageObserver = new MutationObserver(scheduleScrollToLatest);
      messageObserver.observe(messageList, {
        childList: true,
        characterData: true,
        subtree: true,
      });
    }
    unsubscribe = props.agentBridge.subscribe(handleLiveEvent);
    unsubscribeQueue =
      props.agentBridge.subscribeSessionQueueUpdates?.((update) => {
        if (update.sessionId !== props.session.id) return;
        receivedQueueUpdate = true;
        applyQueueItems(update.items);
      }) ?? (() => undefined);

    void props.agentBridge
      .openSession({
        projectPath: props.session.folderPath,
        sessionId: props.session.id,
        ...(initialPrompt().trim() && props.selectedModel
          ? {
              provider:
                props.selectedModel.providerId ??
                props.selectedModel.provider ??
                "",
              model: props.selectedModel.id,
              thinkingLevel: props.thinkingLevel,
            }
          : {}),
      })
      .then(async (session) => {
        if (session.state === "error") {
          throw new Error("Session could not be restored");
        }
        if (disposed) {
          return;
        }
        setLiveSessionId(session.sessionId);
        const restoredModel = session.selectedModel
          ? props.models?.find(
              (model) =>
                model.id === session.selectedModel?.id &&
                (model.providerId ?? model.provider) ===
                  session.selectedModel?.provider,
            )
          : undefined;
        if (restoredModel) setActiveModel(restoredModel);
        if (session.thinkingLevel) {
          setActiveThinkingLevel(session.thinkingLevel);
        }
        runtimeConfigurationLoaded = true;
        const queueSnapshot = receivedQueueUpdate
          ? queueItems()
          : (session.queue ?? []);
        if (session.history?.messages.length || session.liveTurn) {
          setStreamState(
            createConversationStreamState(
              createConversationFromHistory(
                session.history ?? { messages: [] },
                session.liveTurn,
              ),
            ),
          );
          applyQueueItems(queueSnapshot);
          return;
        }
        const prompt = initialPrompt().trim();
        if (!prompt) {
          setStreamState(createConversationStreamState([]));
        } else {
          const liveConversation = createLiveConversation(
            prompt,
            props.session.id,
            initialTurnId,
          );
          setStreamState(createConversationStreamState(liveConversation));
          applyQueueItems(queueSnapshot);
          await props.agentBridge.prompt({
            sessionId: session.sessionId,
            message: prompt,
            turnId: initialTurnId,
          });
          return;
        }
        applyQueueItems(queueSnapshot);
      })
      .catch((error: unknown) => {
        if (disposed) return;
        if (props.onOpenFailed?.(props.session.id) === true) return;
        handleLiveEvent({
          type: "agent_error",
          sessionId: "",
          code: "BRIDGE_ERROR",
          message: error instanceof Error ? error.message : String(error),
        });
      });
  });

  onCleanup(() => {
    disposed = true;
    unsubscribe();
    unsubscribeQueue();
    messageObserver?.disconnect();
    if (
      scrollFrameId !== undefined &&
      typeof cancelAnimationFrame === "function"
    ) {
      cancelAnimationFrame(scrollFrameId);
    }
    scrollFallbackQueued = false;
    messageList = undefined;
  });

  const messages = () => streamState().messages;
  const timeline = () =>
    buildConversationTimeline(
      messages(),
      locale(),
      t("conversation.yesterday"),
    );
  const conversationStatus = () => streamState().status;

  createEffect(() => {
    streamState();
    scheduleScrollToLatest();
  });

  const handleModelChange = async (model: AgentModel) => {
    const sessionId = liveSessionId();
    const updateSequence = ++modelUpdateSequence;
    const previousModel = activeModel();
    const previousThinkingLevel = activeThinkingLevel();
    setActiveModel(model);
    if (
      model.reasoning &&
      !model.thinkingLevels.includes(activeThinkingLevel() ?? "off")
    ) {
      setActiveThinkingLevel(model.defaultThinking);
    }
    try {
      if (sessionId && props.agentBridge.setModel) {
        await props.agentBridge.setModel({
          sessionId,
          provider: model.providerId ?? model.provider ?? "",
          model: model.id,
        });
      }
      if (disposed || updateSequence !== modelUpdateSequence) return;
      props.onModelChange?.(model);
    } catch (error: unknown) {
      if (disposed || updateSequence !== modelUpdateSequence) return;
      setActiveModel(previousModel);
      setActiveThinkingLevel(previousThinkingLevel);
      const message = error instanceof Error ? error.message : String(error);
      handleLiveEvent({
        type: "agent_error",
        sessionId: sessionId ?? props.session.id,
        turnId: streamState().activeTurnId ?? undefined,
        messageId: streamState().activeAssistantId ?? undefined,
        code: "MODEL_SWITCH_FAILED",
        message,
      });
    }
  };

  const handleThinkingChange = async (level: ThinkingLevel) => {
    const sessionId = liveSessionId();
    const updateSequence = ++thinkingUpdateSequence;
    const previousLevel = activeThinkingLevel();
    setActiveThinkingLevel(level);
    try {
      if (sessionId && props.agentBridge.setThinkingLevel) {
        await props.agentBridge.setThinkingLevel({
          sessionId,
          level,
        });
      }
      if (disposed || updateSequence !== thinkingUpdateSequence) return;
      props.onThinkingChange?.(level);
    } catch (error: unknown) {
      if (disposed || updateSequence !== thinkingUpdateSequence) return;
      setActiveThinkingLevel(previousLevel);
      const message = error instanceof Error ? error.message : String(error);
      handleLiveEvent({
        type: "agent_error",
        sessionId: sessionId ?? props.session.id,
        turnId: streamState().activeTurnId ?? undefined,
        messageId: streamState().activeAssistantId ?? undefined,
        code: "THINKING_LEVEL_SWITCH_FAILED",
        message,
      });
    }
  };

  return (
    <main
      class={`conversation-view${props.settings?.["message-density"] === "compact" ? " conversation-view--compact" : ""}`}
    >
      <div class="conversation-view__body">
        <section
          aria-label={t("conversation.aria")}
          class="conversation-view__messages"
          ref={(element) => {
            messageList = element;
          }}
          role="log"
          onScroll={updateScrollIntent}
        >
          <Index each={timeline()}>
            {(item) => (
              <Show
                when={item().type === "time"}
                fallback={
                  <ConversationMessageCard
                    message={
                      (
                        item() as Extract<
                          ConversationTimelineItem,
                          { type: "message" }
                        >
                      ).message
                    }
                    onToggleExecution={toggleMessageExecution}
                    showExecution={props.settings?.["show-execution"] !== false}
                  />
                }
              >
                <time
                  class="conversation-time-separator"
                  datetime={
                    (
                      item() as Extract<
                        ConversationTimelineItem,
                        { type: "time" }
                      >
                    ).createdAt
                  }
                >
                  {
                    (
                      item() as Extract<
                        ConversationTimelineItem,
                        { type: "time" }
                      >
                    ).label
                  }
                </time>
              </Show>
            )}
          </Index>
        </section>

        <ConversationQueuePanel
          deletingTurnIds={deletingQueueTurnIds()}
          error={queueError()}
          items={[
            ...queueItems(),
            ...pendingQueueItems().filter(
              (pending) =>
                !queueItems().some((item) => item.turnId === pending.turnId),
            ),
          ]}
          submittingTurnIds={
            new Set(pendingQueueItems().map((item) => item.turnId))
          }
          onDelete={deleteQueueItem}
        />

        <div class="conversation-view__composer">
          <TaskComposer
            collapsible
            disabled={!liveSessionId()}
            formLabel={t("conversation.followupForm")}
            initialFolder={props.session.folderPath}
            initialFolderSelected
            isRunning={isConversationRunning()}
            models={props.models}
            providers={props.providers}
            onModelChange={handleModelChange}
            onAbort={abortLiveSession}
            onThinkingChange={handleThinkingChange}
            placeholder={t("composer.followupPlaceholder")}
            selectedModel={activeModel()}
            showFolderPicker={false}
            showPromptModeToggle
            submitLabel={t("composer.sendMessage")}
            thinkingLevel={activeThinkingLevel()}
            onSubmit={sendFollowUp}
          />
        </div>
      </div>
    </main>
  );
}
