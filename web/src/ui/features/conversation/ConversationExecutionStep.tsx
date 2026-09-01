import { Show, createMemo } from "solid-js";
import { Icon, type IconName } from "../../components/Icon";
import { useI18n } from "../../../i18n/i18n";
import type { ExecutionStep } from "./conversation-state";
import { ToolResultDetail } from "./ToolResultDetail";
import { presentTool, type ToolDisplayStatus } from "./tool-presentation";

const defaultIcons: Record<ExecutionStep["kind"], IconName> = {
  thinking: "spark",
  execution: "code",
  tool: "tool",
};

const THINKING_WINDOW_CHARACTER_LIMIT = 480;

export function thinkingWindowText(text: string, followTail: boolean) {
  if (text.length <= THINKING_WINDOW_CHARACTER_LIMIT) return text;
  return followTail
    ? `…${text.slice(-THINKING_WINDOW_CHARACTER_LIMIT)}`
    : `${text.slice(0, THINKING_WINDOW_CHARACTER_LIMIT)}…`;
}

export function ConversationExecutionStep(props: {
  step: ExecutionStep;
  active: boolean;
  expanded: boolean;
  contentId: string;
  onToggle: () => void;
}) {
  const { t } = useI18n();
  const status = (): ToolDisplayStatus =>
    props.step.isError || props.step.status === "error"
      ? "error"
      : props.active || props.step.status === "running"
        ? "running"
        : "completed";
  const tool = createMemo(() =>
    props.step.kind === "tool"
      ? presentTool(
          {
            name: props.step.label,
            arguments: props.step.arguments,
            output: props.step.detail,
            isError: props.step.isError,
            status: status(),
          },
          t,
        )
      : undefined,
  );
  const icon = () => tool()?.icon ?? defaultIcons[props.step.kind];
  const detail = () =>
    props.step.error ||
    props.step.detail ||
    (props.step.isError
      ? t("conversation.toolFailedWithoutMessage")
      : t("conversation.toolNoOutput"));
  const visibleThinking = () =>
    thinkingWindowText(props.step.detail ?? "", props.active);

  return (
    <li
      class={`conversation-process__step conversation-process__step--${props.step.kind}`}
      data-active={props.active ? "true" : undefined}
      data-error={props.step.isError ? "true" : undefined}
      data-kind={props.step.kind}
      data-status={status()}
      data-tone={tool()?.tone}
    >
      <span class="conversation-process__step-copy">
        <button
          aria-controls={props.contentId}
          aria-expanded={props.expanded}
          aria-label={
            props.expanded
              ? t("conversation.collapseStep")
              : t("conversation.expandStep")
          }
          class="conversation-process__step-toggle"
          type="button"
          onClick={props.onToggle}
        >
          <span class="conversation-process__step-icon">
            <Icon name={icon()} size={15} />
            <span
              aria-hidden="true"
              class="conversation-process__step-status"
              data-status={status()}
            >
              {status() === "completed" ? "✓" : status() === "error" ? "!" : ""}
            </span>
          </span>

          <Show
            when={props.step.kind === "thinking"}
            fallback={
              <Show
                when={tool()}
                fallback={
                  <span class="conversation-process__step-label">
                    <span>{t(`conversation.step.${props.step.kind}`)}</span>
                    <strong>{props.step.label}</strong>
                  </span>
                }
              >
                {(presentation) => (
                  <span class="conversation-process__step-label conversation-process__tool-summary">
                    <span class="conversation-process__tool-action">
                      {presentation().action}
                    </span>
                    <strong
                      class={
                        presentation().monospace
                          ? "conversation-process__tool-subject conversation-process__tool-subject--mono"
                          : "conversation-process__tool-subject"
                      }
                      title={presentation().subject}
                    >
                      {presentation().subject}
                    </strong>
                    <Show when={presentation().context}>
                      <span class="conversation-process__tool-context">
                        {presentation().context}
                      </span>
                    </Show>
                    <Show when={presentation().result}>
                      <span class="conversation-process__tool-result-summary">
                        {presentation().result}
                      </span>
                    </Show>
                  </span>
                )}
              </Show>
            }
          >
            <span class="conversation-process__step-label conversation-process__thinking-summary">
              <span class="conversation-process__thinking-action">
                {t("conversation.step.thinking")}
              </span>
              <span
                class="conversation-process__thinking-window"
                data-follow={props.active ? "true" : "false"}
                title={props.step.detail}
              >
                <span class="conversation-process__thinking-track">
                  {visibleThinking()}
                </span>
              </span>
            </span>
          </Show>

          <Icon
            class="conversation-process__step-chevron"
            name="chevron-down"
            size={14}
          />
        </button>

        <Show
          when={props.expanded}
          fallback={<div aria-hidden="true" hidden id={props.contentId} />}
        >
          <div class="conversation-process__step-content" id={props.contentId}>
            <Show
              when={props.step.kind === "tool"}
              fallback={
                <span class="conversation-process__step-detail">
                  {detail()}
                </span>
              }
            >
              <Show when={props.step.arguments}>
                <div class="conversation-tool-arguments">
                  <span class="conversation-tool-arguments__label">
                    {t("conversation.toolArguments")}
                  </span>
                  <ToolResultDetail output={props.step.arguments ?? ""} />
                </div>
              </Show>
              <ToolResultDetail output={detail()} />
            </Show>
          </div>
        </Show>
      </span>
    </li>
  );
}
