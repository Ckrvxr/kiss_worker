import {
  For,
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
  completeExecution,
  createConversationFromHistory,
  createLiveConversation,
  failExecution,
  toggleExecutionProcess,
  type ConversationMessage,
} from "./conversation-state";
import type { SessionRecord } from "../home/task-state";
import type {
  AgentBridge,
  AgentEvent,
  AgentModel,
  ThinkingLevel,
} from "../../../bridge/agent-contract";
import { useI18n } from "../../../i18n/i18n";

type ConversationRunStatus = "running" | "completed" | "error";

function ConversationStatusLight(props: { status: ConversationRunStatus }) {
  const { t } = useI18n();
  const label = () =>
    t("conversation.statusAria", {
      status: t(`conversation.status.${props.status}`),
    });

  return (
    <div
      aria-label={label()}
      aria-live="polite"
      class={`conversation-status-light conversation-status-light--${props.status}`}
      role="status"
    >
      <span
        aria-hidden="true"
        class="conversation-status-light__bulb conversation-status-light__bulb--red"
      />
      <span
        aria-hidden="true"
        class="conversation-status-light__bulb conversation-status-light__bulb--yellow"
      />
      <span
        aria-hidden="true"
        class="conversation-status-light__bulb conversation-status-light__bulb--green"
      />
    </div>
  );
}

export type ConversationViewProps = {
  session: SessionRecord;
  agentBridge: AgentBridge;
  models?: AgentModel[];
  selectedModel?: AgentModel;
  thinkingLevel?: ThinkingLevel;
  onModelChange?: (model: AgentModel) => void;
  onThinkingChange?: (level: ThinkingLevel) => void;
};

export function ConversationView(props: ConversationViewProps) {
  const { t } = useI18n();
  const initialPrompt = () => props.session.prompt;
  const initialMessages = createLiveConversation(
    initialPrompt(),
    props.session.id,
  );
  const initialAssistantId = initialMessages.find(
    (message) => message.role === "assistant",
  )?.id;
  const [messages, setMessages] =
    createSignal<ConversationMessage[]>(initialMessages);
  const [turn, setTurn] = createSignal(1);
  const [liveSessionId, setLiveSessionId] = createSignal<string>();
  const [runStatus, setRunStatus] =
    createSignal<ConversationRunStatus>("running");
  let activeAssistantId = initialAssistantId;
  let activeTurnHadError = false;
  let messageList: HTMLElement | undefined;

  const updateMessage = (
    messageId: string,
    update: (message: ConversationMessage) => ConversationMessage,
  ) => {
    setMessages((currentMessages) =>
      currentMessages.map((message) =>
        message.id === messageId ? update(message) : message,
      ),
    );
  };

  const toggleMessageExecution = (messageId: string) => {
    setMessages((currentMessages) =>
      currentMessages.map((message) =>
        message.id === messageId && message.execution
          ? { ...message, execution: toggleExecutionProcess(message.execution) }
          : message,
      ),
    );
  };

  const activeAssistant = () =>
    activeAssistantId
      ? messages().find((message) => message.id === activeAssistantId)
      : undefined;

  const handleLiveEvent = (event: AgentEvent) => {
    if (event.sessionId && event.sessionId !== props.session.id) {
      return;
    }
    const assistant = activeAssistant();
    if (!assistant) return;

    if (event.type === "text_delta") {
      updateMessage(assistant.id, (message) => ({
        ...message,
        content: message.content + event.delta,
      }));
      return;
    }

    if (event.type === "assistant_final") {
      updateMessage(assistant.id, (message) => {
        // A final snapshot is authoritative when present. An empty snapshot
        // must not erase text that already arrived as deltas.
        if (!event.content && message.content) return message;
        return { ...message, content: event.content };
      });
      return;
    }

    if (event.type === "thinking_delta") {
      if (!event.delta) return;
      updateMessage(assistant.id, (message) =>
        message.execution
          ? {
              ...message,
              execution: {
                ...message.execution,
                steps: (() => {
                  const thinkingStepId = `thinking-${message.id}`;
                  const existingStep = message.execution.steps.find(
                    (step) => step.id === thinkingStepId,
                  );
                  if (existingStep) {
                    return message.execution.steps.map((step) =>
                      step.id === thinkingStepId
                        ? { ...step, detail: step.detail + event.delta }
                        : step,
                    );
                  }
                  return [
                    {
                      id: thinkingStepId,
                      kind: "thinking" as const,
                      label: t("conversation.piThinking"),
                      detail: event.delta,
                    },
                    ...message.execution.steps,
                  ];
                })(),
                summary: t("conversation.executionSummary.running", {
                  count: Math.max(message.execution.steps.length, 1),
                }),
              },
            }
          : message,
      );
      return;
    }

    if (event.type === "agent_start") {
      activeTurnHadError = false;
      setRunStatus("running");
      updateMessage(assistant.id, (message) =>
        message.execution
          ? {
              ...message,
              execution: {
                ...message.execution,
                status: "running",
                summary: t("conversation.executionSummary.running", {
                  count: message.execution.steps.length,
                }),
              },
            }
          : message,
      );
      return;
    }

    if (event.type === "tool_start") {
      updateMessage(assistant.id, (message) =>
        message.execution
          ? {
              ...message,
              execution: {
                ...message.execution,
                steps: [
                  ...message.execution.steps,
                  {
                    id: event.toolCallId,
                    kind: "tool",
                    label: event.toolName,
                    detail: t("conversation.stepRunning"),
                  },
                ],
                summary: t("conversation.executionSummary.running", {
                  count: message.execution.steps.length + 1,
                }),
              },
            }
          : message,
      );
      return;
    }

    if (event.type === "tool_update" || event.type === "tool_end") {
      updateMessage(assistant.id, (message) =>
        message.execution
          ? {
              ...message,
              execution: {
                ...message.execution,
                steps: message.execution.steps.map((step) =>
                  step.id === event.toolCallId
                    ? {
                        ...step,
                        detail: event.output || step.detail,
                        ...(event.type === "tool_end" && event.isError
                          ? {
                              isError: true,
                              error: event.output || undefined,
                            }
                          : {}),
                      }
                    : step,
                ),
              },
            }
          : message,
      );
      return;
    }

    if (event.type === "agent_end") {
      setRunStatus(activeTurnHadError ? "error" : "completed");
      updateMessage(assistant.id, (message) =>
        message.execution
          ? message.execution.status === "running"
            ? { ...message, execution: completeExecution(message.execution) }
            : message
          : message,
      );
      if (activeAssistantId === assistant.id) activeAssistantId = undefined;
      return;
    }

    if (event.type === "agent_error") {
      activeTurnHadError = true;
      setRunStatus("error");
      updateMessage(assistant.id, (message) =>
        message.execution
          ? {
              ...message,
              error: event.message,
              execution: failExecution(message.execution),
            }
          : message,
      );
      if (activeAssistantId === assistant.id) activeAssistantId = undefined;
    }
  };

  const appendLiveConversation = (prompt: string) => {
    const nextConversation = createLiveConversation(
      prompt,
      `${props.session.id}-follow-up-${turn()}`,
    );
    setTurn((value) => value + 1);
    setMessages((currentMessages) => [...currentMessages, ...nextConversation]);
    return nextConversation[1].id;
  };

  const sendFollowUp = ({ prompt }: ComposerSubmission) => {
    const sessionId = liveSessionId();
    if (!sessionId || conversationStatus() === "running") return;

    activeTurnHadError = false;
    setRunStatus("running");
    const assistantId = appendLiveConversation(prompt);
    activeAssistantId = assistantId;
    const configure = async () => {
      if (props.selectedModel && props.agentBridge.setModel) {
        await props.agentBridge.setModel({
          sessionId,
          provider: props.selectedModel.provider,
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
      await props.agentBridge.prompt({ sessionId, message: prompt });
    };
    void configure().catch((error: unknown) => {
      activeTurnHadError = true;
      setRunStatus("error");
      updateMessage(assistantId, (message) => ({
        ...message,
        error: error instanceof Error ? error.message : String(error),
        execution: message.execution
          ? failExecution(message.execution)
          : message.execution,
      }));
      if (activeAssistantId === assistantId) activeAssistantId = undefined;
    });
  };

  const abortLiveSession = () => {
    const sessionId = liveSessionId();
    if (!sessionId) return;
    void props.agentBridge.abort({ sessionId }).catch((error: unknown) => {
      handleLiveEvent({
        type: "agent_error",
        sessionId,
        code: "ABORT_FAILED",
        message: error instanceof Error ? error.message : String(error),
      });
    });
  };

  let disposed = false;
  let unsubscribe: () => void = () => undefined;

  onMount(() => {
    unsubscribe = props.agentBridge.subscribe(handleLiveEvent);

    void props.agentBridge
      .openSession({
        projectPath: props.session.folderPath,
        sessionId: props.session.id,
        ...(props.selectedModel
          ? {
              provider: props.selectedModel.provider,
              model: props.selectedModel.id,
              thinkingLevel: props.thinkingLevel,
            }
          : {}),
      })
      .then(async (session) => {
        if (disposed) {
          await props.agentBridge.close({ sessionId: session.sessionId });
          return;
        }
        setLiveSessionId(session.sessionId);
        if (session.history?.messages.length) {
          // A persisted error describes an earlier turn, not the current one.
          setRunStatus("completed");
          setMessages(createConversationFromHistory(session.history));
          activeAssistantId = undefined;
          return;
        }
        const liveConversation = createLiveConversation(
          initialPrompt(),
          props.session.id,
        );
        activeTurnHadError = false;
        setRunStatus("running");
        activeAssistantId = liveConversation[1].id;
        setMessages(liveConversation);
        await props.agentBridge.prompt({
          sessionId: session.sessionId,
          message: initialPrompt(),
        });
      })
      .catch((error: unknown) => {
        if (disposed) return;
        setRunStatus("error");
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
    const sessionId = liveSessionId();
    if (sessionId) void props.agentBridge.close({ sessionId });
  });

  const conversationStatus = () => runStatus();

  createEffect(() => {
    messages();
    if (!messageList) return;
    queueMicrotask(() => {
      if (messageList) messageList.scrollTop = messageList.scrollHeight;
    });
  });

  return (
    <main class="conversation-view">
      <header class="conversation-view__header">
        <div class="conversation-view__heading">
          <ConversationStatusLight status={conversationStatus()} />
          <h1>{props.session.title}</h1>
        </div>
      </header>

      <div class="conversation-view__body">
        <section
          aria-label={t("conversation.aria")}
          class="conversation-view__messages"
          ref={(element) => {
            messageList = element;
          }}
          role="log"
        >
          <For each={messages()}>
            {(message) => (
              <ConversationMessageCard
                message={message}
                onToggleExecution={toggleMessageExecution}
              />
            )}
          </For>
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
            disabled={!liveSessionId() || conversationStatus() === "running"}
            formLabel={t("conversation.followupForm")}
            initialFolder={props.session.folderPath}
            initialFolderSelected
            placeholder={t("composer.followupPlaceholder")}
            showFolderPicker={false}
            submitLabel={t("composer.sendMessage")}
            models={props.models}
            onModelChange={props.onModelChange}
            onThinkingChange={props.onThinkingChange}
            selectedModel={props.selectedModel}
            thinkingLevel={props.thinkingLevel}
            onSubmit={sendFollowUp}
          />
        </div>
      </div>
    </main>
  );
}
