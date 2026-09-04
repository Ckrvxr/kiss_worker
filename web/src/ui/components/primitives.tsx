import {
  Show,
  createUniqueId,
  splitProps,
  type JSX,
  type ParentProps,
} from "solid-js";
import { Dynamic } from "solid-js/web";

export type ButtonVariant =
  "primary" | "secondary" | "ghost" | "danger" | "quiet";
export type ButtonSize = "sm" | "md" | "lg";

export type ButtonProps = ParentProps<
  JSX.ButtonHTMLAttributes<HTMLButtonElement> & {
    variant?: ButtonVariant;
    size?: ButtonSize;
    block?: boolean;
  }
>;

export function Button(props: ButtonProps) {
  const [local, rest] = splitProps(props, [
    "block",
    "children",
    "class",
    "size",
    "variant",
  ]);
  const variant = () => local.variant ?? "secondary";
  const size = () => local.size ?? "md";

  return (
    <button
      {...rest}
      class={`ui-button ui-button--${variant()} ui-button--${size()}${local.block ? " ui-button--block" : ""}${local.class ? ` ${local.class}` : ""}`}
      type={props.type ?? "button"}
    >
      {local.children}
    </button>
  );
}

export type CardProps = ParentProps<{
  as?: "article" | "div" | "section";
  tone?: "default" | "soft" | "accent";
  padding?: "none" | "sm" | "md" | "lg";
  class?: string;
}>;

export function Card(props: CardProps) {
  const [local, rest] = splitProps(props, [
    "as",
    "children",
    "class",
    "padding",
    "tone",
  ]);

  return (
    <Dynamic
      component={local.as ?? "section"}
      {...rest}
      class={`ui-card ui-card--${local.tone ?? "default"} ui-card--padding-${local.padding ?? "md"}${local.class ? ` ${local.class}` : ""}`}
    >
      {local.children}
    </Dynamic>
  );
}

export function PageHeader(props: {
  id?: string;
  eyebrow?: JSX.Element;
  title: JSX.Element;
  description?: JSX.Element;
  children?: JSX.Element;
  class?: string;
}) {
  return (
    <header class={`ui-page-header${props.class ? ` ${props.class}` : ""}`}>
      <div class="ui-page-header__copy">
        <Show when={props.eyebrow}>
          <p class="ui-eyebrow">{props.eyebrow}</p>
        </Show>
        <h1 id={props.id}>{props.title}</h1>
        <Show when={props.description}>
          <p class="ui-page-header__description">{props.description}</p>
        </Show>
      </div>
      <Show when={props.children}>
        <div class="ui-page-header__actions">{props.children}</div>
      </Show>
    </header>
  );
}

export function Badge(props: {
  children: JSX.Element;
  tone?: "neutral" | "success" | "warning" | "danger" | "accent";
  class?: string;
}) {
  return (
    <span
      class={`ui-badge ui-badge--${props.tone ?? "neutral"}${props.class ? ` ${props.class}` : ""}`}
    >
      {props.children}
    </span>
  );
}

export function EmptyState(props: {
  title: JSX.Element;
  description?: JSX.Element;
  children?: JSX.Element;
  icon?: JSX.Element;
  class?: string;
}) {
  const titleId = `ui-empty-state-title-${createUniqueId()}`;

  return (
    <div
      aria-labelledby={titleId}
      class={`ui-empty-state${props.class ? ` ${props.class}` : ""}`}
      role="status"
    >
      <Show when={props.icon}>
        <div aria-hidden="true" class="ui-empty-state__icon">
          {props.icon}
        </div>
      </Show>
      <h2 id={titleId}>{props.title}</h2>
      <Show when={props.description}>
        <p>{props.description}</p>
      </Show>
      <Show when={props.children}>
        <div class="ui-empty-state__actions">{props.children}</div>
      </Show>
    </div>
  );
}

export type SegmentedOption<T extends string> = {
  label: JSX.Element;
  value: T;
};

export function SegmentedControl<T extends string>(props: {
  ariaLabel: string;
  options: readonly SegmentedOption<T>[];
  value: T;
  disabled?: boolean;
  onChange: (value: T) => void;
  class?: string;
}) {
  return (
    <div
      aria-label={props.ariaLabel}
      class={`ui-segmented-control${props.class ? ` ${props.class}` : ""}`}
      role="group"
    >
      {props.options.map((option) => (
        <button
          aria-pressed={props.value === option.value}
          class="ui-segmented-control__button"
          disabled={props.disabled}
          type="button"
          onClick={() => props.onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
