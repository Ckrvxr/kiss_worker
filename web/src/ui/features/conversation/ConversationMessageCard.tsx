import { Index, Show } from "solid-js";
import { Icon, type IconName } from "../../components/Icon";
import type {
  ConversationMessage,
  ExecutionStep,
  ExecutionStepKind,
} from "./conversation-state";
import { useI18n } from "../../../i18n/i18n";
import { MarkdownContent } from "./MarkdownContent";
import { ToolResultDetail } from "./ToolResultDetail";
import { parseAgentError } from "./error-formatter";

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
    if (process.retry) {
      return t("conversation.retrying", {
        attempt: process.retry.attempt,
        max: process.retry.maxAttempts,
      });
    }
    return t(`conversation.executionSummary.${process.status}`, {
      count: process.steps.length,
    });
  };
  const stepDetail = (step: ExecutionStep) =>
    step.error ||
    step.detail ||
    (step.isError
      ? t("conversation.toolFailedWithoutMessage")
      : t("conversation.toolNoOutput"));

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

                  <div
                    class="conversation-process-reveal"
                    data-expanded={process().isExpanded ? "true" : "false"}
                  >
                    <div class="conversation-process-reveal__inner">
                      <div
                        aria-label={t("conversation.process")}
                        aria-hidden={process().isExpanded ? "false" : "true"}
                        class="conversation-process"
                        id={`execution-process-${props.message.id}`}
                        role="region"
                      >
                        <Show when={process().steps.length === 0}>
                          <p class="conversation-process__empty">
                            {isRunning()
                              ? t("conversation.waitingResponse")
                              : t("conversation.noTools")}
                          </p>
                        </Show>
                        <ol class="conversation-process__steps">
                          <Index each={process().steps}>
                            {(step) => (
                              <li
                                class={`conversation-process__step conversation-process__step--${step().kind}`}
                                data-error={step().isError ? "true" : undefined}
                                data-kind={step().kind}
                              >
                                <span class="conversation-process__step-icon">
                                  <Icon
                                    name={
                                      stepIcons[
                                        step().kind as ExecutionStepKind
                                      ] ?? "spark"
                                    }
                                    size={15}
                                  />
                                </span>
                                <span class="conversation-process__step-copy">
                                  <span class="conversation-process__step-label">
                                    {t(`conversation.step.${step().kind}`)}
                                    <Show when={step().kind !== "thinking"}>
                                      <strong>{step().label}</strong>
                                    </Show>
                                    <Show when={step().isError}>
                                      <span class="conversation-process__step-error">
                                        {t(
                                          "conversation.toolFailedWithoutMessage",
                                        )}
                                      </span>
                                    </Show>
                                  </span>
                                  <Show
                                    when={step().kind === "tool"}
                                    fallback={
                                      <span class="conversation-process__step-detail">
                                        {stepDetail(step())}
                                      </span>
                                    }
                                  >
                                    <Show
                                      when={
                                        step().kind === "tool" &&
                                        step().arguments
                                      }
                                    >
                                      <div class="conversation-tool-arguments">
                                        <span class="conversation-tool-arguments__label">
                                          {t("conversation.toolArguments")}
                                        </span>
                                        <ToolResultDetail
                                          output={step().arguments ?? ""}
                                        />
                                      </div>
                                    </Show>
                                    <ToolResultDetail
                                      output={stepDetail(step())}
                                    />
                                  </Show>
                                </span>
                              </li>
                            )}
                          </Index>
                        </ol>
                      </div>
                    </div>
                  </div>
                </>
              )}
            </Show>

            <Show when={isRunning() && !props.message.content}>
              <div
                aria-live="polite"
                class="conversation-generating-indicator"
                role="status"
              >
                <div class="conversation-generating-indicator__dots">
                  <span class="generating-dot" />
                  <span class="generating-dot" />
                  <span class="generating-dot" />
                </div>
                <span class="conversation-generating-indicator__text">
                  {execution()?.retry
                    ? t("conversation.retrying", {
                        attempt: execution()!.retry!.attempt,
                        max: execution()!.retry!.maxAttempts,
                      })
                    : t("conversation.generating")}
                </span>
              </div>
            </Show>

            <Show when={props.message.content}>
              <MarkdownContent
                content={props.message.content}
                isStreaming={isRunning()}
              />
            </Show>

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
