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
import {
  appendLiveTurn,
  createConversationFromHistory,
  createConversationStreamState,
  createLiveConversation,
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
  ThinkingLevel,
} from "../../../client/agent-contract";
import { useI18n } from "../../../i18n/i18n";

export type ConversationViewProps = {
  session: SessionRecord;
  agentBridge: AgentClient;
  models?: AgentModel[];
  selectedModel?: AgentModel;
  thinkingLevel?: ThinkingLevel;
  onModelChange?: (model: AgentModel) => void;
  onThinkingChange?: (level: ThinkingLevel) => void;
  onOpenFailed?: (sessionId: string) => boolean;
};

export function ConversationView(props: ConversationViewProps) {
  const { locale, t } = useI18n();
  const initialPrompt = () => props.session.prompt;
  const createTurnId = () => `turn-${crypto.randomUUID()}`;
  const initialTurnId = createTurnId();
  const initialMessages = createLiveConversation(
    initialPrompt(),
    props.session.id,
    initialTurnId,
  );
  const [streamState, setStreamState] = createSignal<ConversationStreamState>(
    createConversationStreamState(initialMessages),
  );
  const [turn, setTurn] = createSignal(1);
  const [liveSessionId, setLiveSessionId] = createSignal<string>();
  let messageList: HTMLElement | undefined;
  let messageObserver: MutationObserver | undefined;
  let followsLatestOutput = true;
  let scrollUpdateQueued = false;

  const updateScrollIntent = () => {
    if (!messageList) return;
    const distanceFromBottom =
      messageList.scrollHeight -
      messageList.scrollTop -
      messageList.clientHeight;
    followsLatestOutput = distanceFromBottom <= 96;
  };

  const scheduleScrollToLatest = () => {
    if (!messageList || !followsLatestOutput || scrollUpdateQueued) return;
    scrollUpdateQueued = true;
    queueMicrotask(() => {
      scrollUpdateQueued = false;
      if (!messageList || !followsLatestOutput) return;
      messageList.scrollTop = messageList.scrollHeight;
    });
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

  const appendLiveConversation = (prompt: string) => {
    const turnNumber = turn();
    const idPrefix = `${props.session.id}-follow-up-${turnNumber}`;
    const turnId = createTurnId();
    followsLatestOutput = true;
    setTurn((value) => value + 1);
    setStreamState((current) =>
      appendLiveTurn(current, prompt, idPrefix, turnId),
    );
    return { assistantId: `${idPrefix}-assistant`, turnId };
  };

  const sendFollowUp = ({ prompt }: ComposerSubmission) => {
    const sessionId = liveSessionId();
    if (!sessionId || conversationStatus() === "running") return;

    const { assistantId, turnId } = appendLiveConversation(prompt);
    const configure = async () => {
      if (props.selectedModel && props.agentBridge.setModel) {
        await props.agentBridge.setModel({
          sessionId,
          provider:
            props.selectedModel.providerId ??
            props.selectedModel.provider ??
            "",
          model: props.selectedModel.id,
        });
      }
      if (
        props.selectedModel?.reasoning &&
        props.thinkingLevel &&
        props.agentBridge.setThinkingLevel
      ) {
        await props.agentBridge.setThinkingLevel({
          sessionId,
          level: props.thinkingLevel,
        });
      }
      await props.agentBridge.prompt({ sessionId, message: prompt, turnId });
    };
    void configure().catch((error: unknown) => {
      handleLiveEvent({
        type: "agent_error",
        sessionId,
        turnId,
        messageId: assistantId,
        code: "BRIDGE_ERROR",
        message: error instanceof Error ? error.message : String(error),
      });
    });
  };

  const abortLiveSession = () => {
    const sessionId = liveSessionId();
    if (!sessionId) return;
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

    void props.agentBridge
      .openSession({
        projectPath: props.session.folderPath,
        sessionId: props.session.id,
        ...(props.selectedModel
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
        if (session.history?.messages.length || session.liveTurn) {
          setStreamState(
            createConversationStreamState(
              createConversationFromHistory(
                session.history ?? { messages: [] },
                session.liveTurn,
              ),
            ),
          );
          return;
        }
        const prompt = initialPrompt().trim();
        if (!prompt) {
          setStreamState(createConversationStreamState([]));
          return;
        }
        const liveConversation = createLiveConversation(
          prompt,
          props.session.id,
          initialTurnId,
        );
        setStreamState(createConversationStreamState(liveConversation));
        await props.agentBridge.prompt({
          sessionId: session.sessionId,
          message: prompt,
          turnId: initialTurnId,
        });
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
    messageObserver?.disconnect();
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
    try {
      if (sessionId && props.agentBridge.setModel) {
        await props.agentBridge.setModel({
          sessionId,
          provider: model.providerId ?? model.provider ?? "",
          model: model.id,
        });
      }
      props.onModelChange?.(model);
    } catch (error: unknown) {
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
    try {
      if (sessionId && props.agentBridge.setThinkingLevel) {
        await props.agentBridge.setThinkingLevel({
          sessionId,
          level,
        });
      }
      props.onThinkingChange?.(level);
    } catch (error: unknown) {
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
    <main class="conversation-view">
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

        <div class="conversation-view__composer">
          <Show when={conversationStatus() === "running"}>
            <button
              class="conversation-abort-button"
              type="button"
              onClick={abortLiveSession}
            >
              {t("conversation.stop")}
            </button>
          </Show>
          <TaskComposer
            collapsible
            disabled={!liveSessionId() || conversationStatus() === "running"}
            formLabel={t("conversation.followupForm")}
            initialFolder={props.session.folderPath}
            initialFolderSelected
            models={props.models}
            onModelChange={handleModelChange}
            onThinkingChange={handleThinkingChange}
            placeholder={t("composer.followupPlaceholder")}
            selectedModel={props.selectedModel}
            showFolderPicker={false}
            submitLabel={t("composer.sendMessage")}
            thinkingLevel={props.thinkingLevel}
            onSubmit={sendFollowUp}
          />
        </div>
      </div>
    </main>
  );
}
