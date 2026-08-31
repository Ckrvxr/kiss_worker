import { Index, Show, createSignal } from "solid-js";
import { Icon, type IconName } from "../../components/Icon";
import { useI18n } from "../../../i18n/i18n";
import type {
  ConversationActivityItem,
  ExecutionStep,
  ExecutionStepKind,
} from "./conversation-state";
import { ToolResultDetail } from "./ToolResultDetail";

const stepIcons: Record<ExecutionStepKind, IconName> = {
  thinking: "spark",
  execution: "code",
  tool: "message",
};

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
  const stepDetail = (step: ExecutionStep) =>
    step.error ||
    step.detail ||
    (step.isError
      ? t("conversation.toolFailedWithoutMessage")
      : t("conversation.toolNoOutput"));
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
                {(step) => (
                  <li
                    class={`conversation-process__step conversation-process__step--${step().kind}`}
                    data-error={step().isError ? "true" : undefined}
                    data-kind={step().kind}
                  >
                    <span class="conversation-process__step-copy">
                      <button
                        aria-controls={stepContentId(step().id)}
                        aria-expanded={expandedStepIds().has(step().id)}
                        aria-label={
                          expandedStepIds().has(step().id)
                            ? t("conversation.collapseStep")
                            : t("conversation.expandStep")
                        }
                        class="conversation-process__step-toggle"
                        type="button"
                        onClick={() => toggleStep(step().id)}
                      >
                        <span class="conversation-process__step-icon">
                          <Icon
                            name={
                              stepIcons[step().kind as ExecutionStepKind] ??
                              "spark"
                            }
                            size={15}
                          />
                        </span>
                        <span class="conversation-process__step-label">
                          {t(`conversation.step.${step().kind}`)}
                          <Show when={step().kind !== "thinking"}>
                            <strong>{step().label}</strong>
                          </Show>
                          <Show when={step().isError}>
                            <span class="conversation-process__step-error">
                              {t("conversation.toolFailedWithoutMessage")}
                            </span>
                          </Show>
                        </span>
                        <Icon
                          class="conversation-process__step-chevron"
                          name="chevron-down"
                          size={14}
                        />
                      </button>
                      <Show
                        when={expandedStepIds().has(step().id)}
                        fallback={
                          <div
                            aria-hidden="true"
                            hidden
                            id={stepContentId(step().id)}
                          />
                        }
                      >
                        <div
                          class="conversation-process__step-content"
                          id={stepContentId(step().id)}
                        >
                          <Show
                            when={step().kind === "tool"}
                            fallback={
                              <span class="conversation-process__step-detail">
                                {stepDetail(step())}
                              </span>
                            }
                          >
                            <Show
                              when={step().kind === "tool" && step().arguments}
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
                            <ToolResultDetail output={stepDetail(step())} />
                          </Show>
                        </div>
                      </Show>
                    </span>
                  </li>
                )}
              </Index>
            </ol>
          </div>
        </div>
      </div>
    </section>
  );
}
