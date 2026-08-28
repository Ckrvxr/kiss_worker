import { For, Show } from "solid-js";
import { Icon, type IconName } from "../../components/Icon";
import type {
  ConversationMessage,
  ExecutionStep,
  ExecutionStepKind,
} from "./conversation-state";
import { useI18n } from "../../../i18n/i18n";

const stepIcons: Record<ExecutionStepKind, IconName> = {
  thinking: "spark",
  execution: "code",
  tool: "message",
};

export function ConversationMessageCard(props: {
  message: ConversationMessage;
  onToggleExecution: (messageId: string) => void;
}) {
  const { t } = useI18n();
  const execution = () => props.message.execution;
  const isRunning = () => execution()?.status === "running";
  const isError = () => execution()?.status === "error";
  const processLabel = () =>
    execution()?.isExpanded
      ? t("conversation.collapse")
      : t("conversation.expand");
  const executionSummary = () => {
    const process = execution();
    if (!process) return "";
    return t(`conversation.executionSummary.${process.status}`, {
      count: process.steps.length,
    });
  };
  const stepDetail = (step: ExecutionStep) =>
    step.isError
      ? t("conversation.toolFailed", {
          message: step.error || t("conversation.toolFailedWithoutMessage"),
        })
      : step.detail;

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
          <span>
            {props.message.role === "user"
              ? t("conversation.justNow")
              : t("conversation.aiReply")}
          </span>
        </div>
        <div class="conversation-message__body">
          <Show when={props.message.role === "user"}>
            <p>{props.message.content}</p>
          </Show>

          <Show when={props.message.role === "assistant"}>
            <Show when={execution()}>
              {(process) => (
                <>
                  <button
                    aria-controls={`execution-process-${props.message.id}`}
                    aria-expanded={process().isExpanded}
                    aria-label={processLabel()}
                    class={`conversation-process-toggle ${
                      isRunning()
                        ? "conversation-process-toggle--running"
                        : isError()
                          ? "conversation-process-toggle--error"
                          : ""
                    }`}
                    type="button"
                    onClick={() => props.onToggleExecution(props.message.id)}
                  >
                    <span class="conversation-process-toggle__status" />
                    <span class="conversation-process-toggle__summary">
                      {executionSummary()}
                    </span>
                    <Icon
                      class="conversation-process-toggle__chevron"
                      name="chevron-down"
                      size={16}
                    />
                  </button>

                  <Show when={process().isExpanded}>
                    <div
                      aria-label={t("conversation.process")}
                      class="conversation-process"
                      id={`execution-process-${props.message.id}`}
                      role="region"
                    >
                      <Show when={process().steps.length === 0}>
                        <p class="conversation-process__empty">
                          {isRunning()
                            ? t("conversation.waiting")
                            : t("conversation.noTools")}
                        </p>
                      </Show>
                      <ol class="conversation-process__steps">
                        <For each={process().steps}>
                          {(step) => (
                            <li class="conversation-process__step">
                              <span class="conversation-process__step-icon">
                                <Icon name={stepIcons[step.kind]} size={15} />
                              </span>
                              <span class="conversation-process__step-copy">
                                <span class="conversation-process__step-label">
                                  {t(`conversation.step.${step.kind}`)}
                                  <Show when={step.kind !== "thinking"}>
                                    <strong>{step.label}</strong>
                                  </Show>
                                </span>
                                <span class="conversation-process__step-detail">
                                  {stepDetail(step)}
                                </span>
                              </span>
                            </li>
                          )}
                        </For>
                      </ol>
                    </div>
                  </Show>
                </>
              )}
            </Show>
            <Show when={props.message.content}>
              <p aria-live={isRunning() ? "polite" : undefined}>
                {props.message.content}
              </p>
            </Show>
            <Show when={props.message.error}>
              {(error) => (
                <p aria-live="assertive">
                  {t("conversation.agentFailed", { message: error() })}
                </p>
              )}
            </Show>
          </Show>
        </div>
      </div>
    </article>
  );
}
