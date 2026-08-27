import { For, Show, createSignal, onCleanup, onMount } from "solid-js";
import {
  TaskComposer,
  type ComposerSubmission,
} from "../../components/TaskComposer";
import { ConversationMessageCard } from "./ConversationMessageCard";
import {
  completeExecution,
  createConversationFromHistory,
  createDemoConversation,
  createLiveConversation,
  toggleExecutionProcess,
  type ConversationMessage,
} from "./conversation-state";
import type { TaskRecord } from "../home/task-state";
import type { AgentBridge, AgentEvent } from "../../../bridge/agent-contract";

const DEMO_EXECUTION_DELAY = 900;

type ConversationRunStatus = "running" | "completed";

const conversationStatusLabels: Record<ConversationRunStatus, string> = {
  running: "执行中",
  completed: "已完成",
};

function ConversationStatusLight(props: { status: ConversationRunStatus }) {
  const label = () => `运行状态：${conversationStatusLabels[props.status]}`;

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
  task: TaskRecord;
  agentBridge?: AgentBridge;
};

export function ConversationView(props: ConversationViewProps) {
  const initialPrompt = () => props.task.prompt ?? props.task.title;
  const [messages, setMessages] = createSignal<ConversationMessage[]>(
    props.agentBridge
      ? createLiveConversation(initialPrompt(), props.task.id)
      : createDemoConversation(props.task.title, props.task.id),
  );
  const [turn, setTurn] = createSignal(1);
  const [liveSessionId, setLiveSessionId] = createSignal<string>();
  const timers = new Set<number>();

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

  const completeMessage = (messageId: string) => {
    updateMessage(messageId, (message) =>
      message.execution
        ? {
            ...message,
            content: "我已经梳理好方向，接下来会把改动拆成几个清晰的小步骤。",
            execution: completeExecution(message.execution),
          }
        : message,
    );
  };

  const scheduleCompletion = (messageId: string) => {
    const timer = window.setTimeout(() => {
      timers.delete(timer);
      completeMessage(messageId);
    }, DEMO_EXECUTION_DELAY);
    timers.add(timer);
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

  const latestAssistant = () =>
    messages()
      .filter((message) => message.role === "assistant")
      .at(-1);

  const handleLiveEvent = (event: AgentEvent) => {
    const currentSessionId = liveSessionId();
    if (
      currentSessionId &&
      event.sessionId &&
      event.sessionId !== currentSessionId
    ) {
      return;
    }
    const assistant = latestAssistant();
    if (!assistant) return;

    if (event.type === "text_delta") {
      updateMessage(assistant.id, (message) => ({
        ...message,
        content: message.content + event.delta,
      }));
      return;
    }

    if (event.type === "agent_start") {
      updateMessage(assistant.id, (message) =>
        message.execution
          ? {
              ...message,
              execution: {
                ...message.execution,
                status: "running",
                summary: `正在执行 · ${message.execution.steps.length} 个步骤`,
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
                    detail: "正在运行",
                  },
                ],
                summary: `正在执行 · ${message.execution.steps.length + 1} 个步骤`,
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
                        detail:
                          event.type === "tool_end" && event.isError
                            ? `执行失败：${event.output || "工具执行失败"}`
                            : event.output || step.detail,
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
      updateMessage(assistant.id, (message) =>
        message.execution
          ? { ...message, execution: completeExecution(message.execution) }
          : message,
      );
      return;
    }

    if (event.type === "agent_error") {
      updateMessage(assistant.id, (message) =>
        message.execution
          ? {
              ...message,
              content: message.content
                ? `${message.content}\n\n执行失败：${event.message}`
                : `执行失败：${event.message}`,
              execution: completeExecution(message.execution),
            }
          : message,
      );
    }
  };

  const appendLiveConversation = (prompt: string) => {
    const nextConversation = createLiveConversation(
      prompt,
      `${props.task.id}-follow-up-${turn()}`,
    );
    setTurn((value) => value + 1);
    setMessages((currentMessages) => [...currentMessages, ...nextConversation]);
    return nextConversation[1].id;
  };

  const sendFollowUp = ({ prompt }: ComposerSubmission) => {
    if (props.agentBridge) {
      const sessionId = liveSessionId();
      if (!sessionId) return;

      const assistantId = appendLiveConversation(prompt);
      void props.agentBridge
        .prompt({ sessionId, message: prompt })
        .catch((error: unknown) => {
          updateMessage(assistantId, (message) => ({
            ...message,
            content: `执行失败：${error instanceof Error ? error.message : String(error)}`,
            execution: message.execution
              ? completeExecution(message.execution)
              : message.execution,
          }));
        });
      return;
    }

    const nextConversation = createDemoConversation(
      prompt,
      `${props.task.id}-follow-up-${turn()}`,
    );
    setTurn((value) => value + 1);
    setMessages((currentMessages) => [...currentMessages, ...nextConversation]);
    scheduleCompletion(nextConversation[1].id);
  };

  const abortLiveSession = () => {
    const sessionId = liveSessionId();
    if (!props.agentBridge || !sessionId) return;
    void props.agentBridge.abort({ sessionId }).catch((error: unknown) => {
      handleLiveEvent({
        type: "agent_error",
        sessionId,
        code: "ABORT_FAILED",
        message: error instanceof Error ? error.message : String(error),
      });
    });
  };

  onMount(() => {
    if (!props.agentBridge) {
      scheduleCompletion(`${props.task.id}-assistant`);
      return;
    }

    let disposed = false;
    const unsubscribe = props.agentBridge.subscribe(handleLiveEvent);

    void props.agentBridge
      .openProjectSession({ projectPath: props.task.folderPath })
      .then(async (session) => {
        if (disposed) {
          await props.agentBridge?.close({ sessionId: session.sessionId });
          return;
        }
        setLiveSessionId(session.sessionId);
        if (session.history?.messages.length) {
          setMessages(createConversationFromHistory(session.history));
          return;
        }
        setMessages(createLiveConversation(initialPrompt(), props.task.id));
        await props.agentBridge?.prompt({
          sessionId: session.sessionId,
          message: initialPrompt(),
        });
      })
      .catch((error: unknown) => {
        if (disposed) return;
        handleLiveEvent({
          type: "agent_error",
          sessionId: "",
          code: "BRIDGE_ERROR",
          message: error instanceof Error ? error.message : String(error),
        });
      });

    onCleanup(() => {
      disposed = true;
      unsubscribe();
      const sessionId = liveSessionId();
      if (sessionId) void props.agentBridge?.close({ sessionId });
    });
  });

  onCleanup(() => {
    timers.forEach((timer) => window.clearTimeout(timer));
    timers.clear();
  });

  const conversationStatus = (): ConversationRunStatus =>
    messages().some((message) => message.execution?.status === "running")
      ? "running"
      : "completed";

  return (
    <main class="conversation-view">
      <header class="conversation-view__header">
        <div class="conversation-view__heading">
          <ConversationStatusLight status={conversationStatus()} />
          <h1>{props.task.title}</h1>
        </div>
      </header>

      <div class="conversation-view__body">
        <section
          aria-label="Conversation"
          class="conversation-view__messages"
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
          <Show when={props.agentBridge && conversationStatus() === "running"}>
            <button
              class="conversation-abort-button"
              type="button"
              onClick={abortLiveSession}
            >
              停止执行
            </button>
          </Show>
          <TaskComposer
            formLabel="Send a follow-up message"
            initialFolder={props.task.folderPath}
            placeholder="继续告诉我下一步，我会接着处理"
            showFolderPicker={false}
            submitLabel="Send message"
            onSubmit={sendFollowUp}
          />
          <Show when={!props.agentBridge}>
            <p class="conversation-view__demo-note">
              当前为演示模式，发送消息会模拟一轮执行过程。
            </p>
          </Show>
        </div>
      </div>
    </main>
  );
}
