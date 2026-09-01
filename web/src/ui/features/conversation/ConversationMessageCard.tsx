import { Index, Show } from "solid-js";
import { useI18n } from "../../../i18n/i18n";
import { MarkdownContent } from "./MarkdownContent";
import { parseAgentError } from "./error-formatter";
import { ConversationActivityCard } from "./ConversationActivityCard";
import type {
  ConversationActivityItem,
  ConversationBodyItem,
  ConversationMessage,
  ConversationTurnItem,
} from "./conversation-state";

function fallbackTurnItems(
  message: ConversationMessage,
): ConversationTurnItem[] {
  return [
    ...(message.execution
      ? [
          {
            type: "activity" as const,
            id: `${message.id}-activity-0`,
            execution: message.execution,
          },
        ]
      : []),
    ...(message.content
      ? [
          {
            type: "final" as const,
            id: `${message.id}-body-0`,
            content: message.content,
          },
        ]
      : []),
  ];
}

export function ConversationMessageCard(props: {
  message: ConversationMessage;
  onToggleExecution: (messageId: string, activityId?: string) => void;
  showExecution?: boolean;
}) {
  const { t } = useI18n();
  const turnItems = () =>
    props.message.turnItems ?? fallbackTurnItems(props.message);
  const visibleTurnItems = () =>
    turnItems().filter(
      (item) =>
        (item.type !== "activity" || item.execution.steps.length > 0) &&
        (props.showExecution !== false || item.type !== "activity"),
    );

  return (
    <article
      class={`conversation-message conversation-message--${props.message.role}`}
    >
      <div aria-hidden="true" class="conversation-message__avatar">
        {props.message.role === "user"
          ? t("conversation.you").slice(0, 1)
          : "kw"}
      </div>
      <div class="conversation-message__content">
        <div class="conversation-message__meta">
          <strong>
            {props.message.role === "user"
              ? t("conversation.you")
              : t("conversation.ai")}
          </strong>
        </div>
        <div class="conversation-message__body">
          <Show
            when={props.message.role === "assistant"}
            fallback={<p>{props.message.content}</p>}
          >
            <div class="conversation-turn-stream">
              <Index each={visibleTurnItems()}>
                {(item) => (
                  <Show
                    when={item().type === "activity"}
                    fallback={
                      <ConversationBodyBlock
                        item={item() as ConversationBodyItem}
                        isStreaming={
                          props.message.execution?.status === "running" &&
                          item().type === "body"
                        }
                      />
                    }
                  >
                    <ConversationActivityCard
                      item={item() as ConversationActivityItem}
                      onToggle={(activityId) =>
                        props.onToggleExecution(props.message.id, activityId)
                      }
                    />
                  </Show>
                )}
              </Index>
            </div>

            <Show when={props.message.error}>
              {(error) => {
                const formatted = parseAgentError(error(), t);
                return (
                  <div
                    aria-live="assertive"
                    class={`conversation-message__error conversation-message__error--${formatted.category}`}
                    role="alert"
                  >
                    <div class="conversation-message__error-header">
                      <strong class="conversation-message__error-title">
                        {formatted.title}
                      </strong>
                    </div>
                    <div class="conversation-message__error-detail">
                      {formatted.detail}
                    </div>
                    <Show when={formatted.tip}>
                      <div class="conversation-message__error-tip">
                        <span class="conversation-message__error-tip-label">
                          {t("conversation.errorTipLabel")}
                        </span>
                        <span>{formatted.tip}</span>
                      </div>
                    </Show>
                  </div>
                );
              }}
            </Show>
          </Show>
        </div>
      </div>
    </article>
  );
}

function ConversationBodyBlock(props: {
  item: ConversationBodyItem;
  isStreaming: boolean;
}) {
  return (
    <div
      class={`conversation-turn-item conversation-turn-body conversation-turn-body--${props.item.type}`}
      data-turn-item={props.item.type}
    >
      <MarkdownContent
        content={props.item.content}
        isStreaming={props.isStreaming}
      />
    </div>
  );
}
