import { For, Show } from "solid-js";
import type { SessionPromptQueueItem } from "../../../client/agent-contract";
import { useI18n } from "../../../i18n/i18n";

export type ConversationQueuePanelProps = {
  items: SessionPromptQueueItem[];
  error?: string;
  deletingTurnIds?: ReadonlySet<string>;
  submittingTurnIds?: ReadonlySet<string>;
  onDelete: (item: SessionPromptQueueItem) => void;
};

const statusKey = (status: SessionPromptQueueItem["status"]) =>
  `conversation.queue.status.${status}`;

export function ConversationQueuePanel(props: ConversationQueuePanelProps) {
  const { t } = useI18n();
  const visibleItems = () =>
    props.items.filter((item) => item.status === "queued");
  const hasQueueInfo = () => visibleItems().length > 0 || Boolean(props.error);

  return (
    <Show when={hasQueueInfo()}>
      <section
        aria-label={t("conversation.queueLabel")}
        class="conversation-queue"
      >
        <div class="conversation-queue__card">
          <div class="conversation-queue__header">
            <h2>{t("conversation.queueLabel")}</h2>
            <Show when={visibleItems().length > 0}>
              <span class="conversation-queue__count">
                {visibleItems().length}
              </span>
            </Show>
          </div>
          <Show when={visibleItems().length > 0}>
            <ol class="conversation-queue__list">
              <For each={visibleItems()}>
                {(item) => (
                  <li
                    class="conversation-queue__item"
                    data-queue-status={item.status}
                  >
                    <div class="conversation-queue__item-content">
                      <p>{item.message}</p>
                      <span class="conversation-queue__status">
                        {props.submittingTurnIds?.has(item.turnId)
                          ? t("conversation.queueSubmitting")
                          : t(statusKey(item.status))}
                      </span>
                      <Show when={item.errorMessage}>
                        <span class="conversation-queue__error">
                          {item.errorMessage}
                        </span>
                      </Show>
                    </div>
                    <Show
                      when={
                        item.status === "queued" &&
                        !props.submittingTurnIds?.has(item.turnId)
                      }
                    >
                      <button
                        aria-label={
                          props.deletingTurnIds?.has(item.turnId)
                            ? t("conversation.queueDeleting")
                            : t("conversation.queueDelete")
                        }
                        class="conversation-queue__delete"
                        disabled={props.deletingTurnIds?.has(item.turnId)}
                        title={
                          props.deletingTurnIds?.has(item.turnId)
                            ? t("conversation.queueDeleting")
                            : t("conversation.queueDelete")
                        }
                        type="button"
                        onClick={() => props.onDelete(item)}
                      >
                        {props.deletingTurnIds?.has(item.turnId)
                          ? t("conversation.queueDeletingShort")
                          : t("conversation.queueDeleteShort")}
                      </button>
                    </Show>
                  </li>
                )}
              </For>
            </ol>
          </Show>
          <Show when={props.error}>
            <p aria-live="polite" class="conversation-queue__operation-error">
              {props.error}
            </p>
          </Show>
        </div>
      </section>
    </Show>
  );
}
