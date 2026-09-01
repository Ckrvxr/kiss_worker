import { Index, Show, createSignal } from "solid-js";
import { Icon } from "../../components/Icon";
import { useI18n } from "../../../i18n/i18n";
import type { ConversationActivityItem } from "./conversation-state";
import { ConversationExecutionStep } from "./ConversationExecutionStep";

export function ConversationActivityCard(props: {
  item: ConversationActivityItem;
  onToggle: (activityId: string) => void;
}) {
  const { t } = useI18n();
  const [expandedStepIds, setExpandedStepIds] = createSignal<
    ReadonlySet<string>
  >(new Set());
  const execution = () => props.item.execution;
  const isRunning = () => execution().status === "running";
  const isInterrupted = () => execution().status === "interrupted";
  const isError = () => execution().status === "error";
  const processLabel = () =>
    execution().isExpanded
      ? t("conversation.collapse")
      : t("conversation.expand");
  const executionSummary = () => {
    const process = execution();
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
  const stepContentId = (stepId: string) =>
    `execution-step-${props.item.id}-${stepId}`;
  const toggleStep = (stepId: string) => {
    setExpandedStepIds((current) => {
      const next = new Set(current);
      if (next.has(stepId)) next.delete(stepId);
      else next.add(stepId);
      return next;
    });
  };

  return (
    <section
      class="conversation-turn-item conversation-activity-card"
      data-turn-item="activity"
    >
      <button
        aria-controls={`execution-process-${props.item.id}`}
        aria-expanded={execution().isExpanded}
        aria-label={processLabel()}
        class={`conversation-process-toggle ${
          isRunning()
            ? "conversation-process-toggle--running"
            : isError()
              ? "conversation-process-toggle--error"
              : isInterrupted()
                ? "conversation-process-toggle--interrupted"
                : ""
        }`}
        type="button"
        onClick={() => props.onToggle(props.item.id)}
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
        data-expanded={execution().isExpanded ? "true" : "false"}
      >
        <div class="conversation-process-reveal__inner">
          <div
            aria-label={t("conversation.process")}
            aria-hidden={execution().isExpanded ? "false" : "true"}
            class="conversation-process"
            id={`execution-process-${props.item.id}`}
            role="region"
          >
            <Show when={execution().steps.length === 0}>
              <Show
                when={isRunning()}
                fallback={
                  <p class="conversation-process__empty">
                    {t("conversation.noTools")}
                  </p>
                }
              >
                <div
                  aria-live="polite"
                  class="conversation-generating-indicator conversation-activity-status"
                  role="status"
                >
                  <div class="conversation-generating-indicator__dots">
                    <span class="generating-dot" />
                    <span class="generating-dot" />
                    <span class="generating-dot" />
                  </div>
                  <span class="conversation-generating-indicator__text">
                    {execution().retry
                      ? t("conversation.retrying", {
                          attempt: execution()!.retry!.attempt,
                          max: execution()!.retry!.maxAttempts,
                        })
                      : t("conversation.waitingResponse")}
                  </span>
                </div>
              </Show>
            </Show>
            <ol class="conversation-process__steps">
              <Index each={execution().steps}>
                {(step, index) => (
                  <ConversationExecutionStep
                    active={
                      isRunning() &&
                      index === execution().steps.length - 1 &&
                      (step().kind === "thinking" ||
                        step().status === "running")
                    }
                    contentId={stepContentId(step().id)}
                    expanded={expandedStepIds().has(step().id)}
                    step={step()}
                    onToggle={() => toggleStep(step().id)}
                  />
                )}
              </Index>
            </ol>
          </div>
        </div>
      </div>
    </section>
  );
}
