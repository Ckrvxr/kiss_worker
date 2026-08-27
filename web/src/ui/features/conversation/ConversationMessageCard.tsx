import { For, Show } from "solid-js";
import { Icon, type IconName } from "../../components/Icon";
import type {
  ConversationMessage,
  ExecutionStepKind,
} from "./conversation-state";

const stepLabels: Record<ExecutionStepKind, string> = {
  thinking: "思考",
  execution: "执行",
  tool: "工具结果",
};

const stepIcons: Record<ExecutionStepKind, IconName> = {
  thinking: "spark",
  execution: "code",
  tool: "message",
};

export function ConversationMessageCard(props: {
  message: ConversationMessage;
  onToggleExecution: (messageId: string) => void;
}) {
  const execution = () => props.message.execution;
  const isRunning = () => execution()?.status === "running";
  const isError = () => execution()?.status === "error";
  const processLabel = () =>
    execution()?.isExpanded
      ? "Collapse execution process"
      : "Expand execution process";

  return (
    <article
      class={`conversation-message conversation-message--${props.message.role}`}
    >
      <div aria-hidden="true" class="conversation-message__avatar">
        {props.message.role === "user" ? "你" : "kw"}
      </div>
      <div class="conversation-message__content">
        <div class="conversation-message__meta">
          <strong>
            {props.message.role === "user" ? "你" : "Kiss Worker"}
          </strong>
          <span>{props.message.role === "user" ? "刚刚" : "AI 回复"}</span>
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
                      {process().summary}
                    </span>
                    <Icon
                      class="conversation-process-toggle__chevron"
                      name="chevron-down"
                      size={16}
                    />
                  </button>

                  <Show when={process().isExpanded}>
                    <div
                      aria-label="Execution process"
                      class="conversation-process"
                      id={`execution-process-${props.message.id}`}
                      role="region"
                    >
                      <Show when={process().steps.length === 0}>
                        <p class="conversation-process__empty">
                          {isRunning()
                            ? "等待 Pi 返回执行信息…"
                            : "本轮没有工具调用"}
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
                                  {stepLabels[step.kind]}
                                  <strong>{step.label}</strong>
                                </span>
                                <span class="conversation-process__step-detail">
                                  {step.detail}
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
          </Show>
        </div>
      </div>
    </article>
  );
}
