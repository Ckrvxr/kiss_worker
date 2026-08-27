import { For, createSignal, onCleanup, onMount } from "solid-js";
import {
  TaskComposer,
  type ComposerSubmission,
} from "../../components/TaskComposer";
import { ConversationMessageCard } from "./ConversationMessageCard";
import {
  completeExecution,
  createDemoConversation,
  toggleExecutionProcess,
  type ConversationMessage,
} from "./conversation-state";
import type { TaskRecord } from "../home/task-state";

const DEMO_EXECUTION_DELAY = 900;

function folderName(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).at(-1) ?? path;
}

export type ConversationViewProps = {
  task: TaskRecord;
  onBack?: () => void;
};

export function ConversationView(props: ConversationViewProps) {
  const [messages, setMessages] = createSignal<ConversationMessage[]>(
    createDemoConversation(props.task.title, props.task.id),
  );
  const [turn, setTurn] = createSignal(1);
  const timers = new Set<number>();

  const completeMessage = (messageId: string) => {
    setMessages((currentMessages) =>
      currentMessages.map((message) =>
        message.id === messageId && message.execution
          ? {
              ...message,
              content: "我已经梳理好方向，接下来会把改动拆成几个清晰的小步骤。",
              execution: completeExecution(message.execution),
            }
          : message,
      ),
    );
  };

  const scheduleCompletion = (messageId: string) => {
    const timer = window.setTimeout(() => {
      timers.delete(timer);
      completeMessage(messageId);
    }, DEMO_EXECUTION_DELAY);
    timers.add(timer);
  };

  onMount(() => {
    scheduleCompletion(`${props.task.id}-assistant`);
  });

  onCleanup(() => {
    timers.forEach((timer) => window.clearTimeout(timer));
    timers.clear();
  });

  const toggleMessageExecution = (messageId: string) => {
    setMessages((currentMessages) =>
      currentMessages.map((message) =>
        message.id === messageId && message.execution
          ? { ...message, execution: toggleExecutionProcess(message.execution) }
          : message,
      ),
    );
  };

  const sendFollowUp = ({ prompt }: ComposerSubmission) => {
    const nextConversation = createDemoConversation(
      prompt,
      `${props.task.id}-follow-up-${turn()}`,
    );
    setTurn((value) => value + 1);
    setMessages((currentMessages) => [...currentMessages, ...nextConversation]);
    scheduleCompletion(nextConversation[1].id);
  };

  return (
    <main class="conversation-view">
      <header class="conversation-view__header">
        <div class="conversation-view__heading">
          {props.onBack && (
            <button
              aria-label="Back to Home"
              class="conversation-view__back"
              title="Back to Home"
              type="button"
              onClick={props.onBack}
            >
              ←
            </button>
          )}
          <div>
            <h1>{props.task.title}</h1>
            <p class="conversation-view__context">
              <span class="conversation-view__context-dot" />
              {folderName(props.task.folderPath)}
              <span>·</span>
              <span>演示对话</span>
            </p>
          </div>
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
          <TaskComposer
            formLabel="Send a follow-up message"
            initialFolder={props.task.folderPath}
            placeholder="继续告诉我下一步，我会接着处理"
            showFolderPicker={false}
            submitLabel="Send message"
            onSubmit={sendFollowUp}
          />
          <p class="conversation-view__demo-note">
            当前为演示模式，发送消息会模拟一轮执行过程。
          </p>
        </div>
      </div>
    </main>
  );
}
