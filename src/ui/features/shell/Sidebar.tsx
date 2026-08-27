import {
  For,
  Show,
  createSignal,
  onCleanup,
  onMount,
  type JSX,
} from "solid-js";
import { Icon, type IconName } from "../../components/Icon";

type SidebarItem = {
  label: string;
  icon: IconName;
};

const appNavigation: SidebarItem[] = [
  { label: "Scheduled", icon: "calendar" },
  { label: "Plugins", icon: "puzzle" },
  { label: "Settings", icon: "settings" },
];

const pinnedItems = ["Kiss Worker roadmap"];
const projectItems = [
  { label: "Kiss Worker", icon: "code" as IconName },
  { label: "Study sprint", icon: "graduation" as IconName },
];
const recentItems = [
  "Polish the home experience",
  "Sketch a research plan",
  "Fix API retry loop",
];

const SIDEBAR_DEFAULT_WIDTH = 260;
const SIDEBAR_MIN_WIDTH = 220;
const SIDEBAR_MAX_WIDTH = 420;
const SIDEBAR_RESIZE_STEP = 16;

function clampSidebarWidth(width: number): number {
  return Math.min(SIDEBAR_MAX_WIDTH, Math.max(SIDEBAR_MIN_WIDTH, width));
}

function SidebarLink(
  props: SidebarItem & { collapsed: boolean; active?: boolean },
) {
  return (
    <button
      aria-label={props.label}
      class={`sidebar-link ${props.active ? "sidebar-link--active" : ""}`}
      title={props.collapsed ? props.label : undefined}
      type="button"
    >
      <Icon name={props.icon} size={19} />
      <Show when={!props.collapsed}>
        <span class="sidebar-link__label">{props.label}</span>
      </Show>
    </button>
  );
}

function SidebarSection(props: {
  label: string;
  collapsed: boolean;
  children: JSX.Element;
}) {
  return (
    <section aria-label={props.label} class="sidebar-section">
      <Show when={!props.collapsed}>
        <h2 class="sidebar-section__title">{props.label}</h2>
      </Show>
      {props.children}
    </section>
  );
}

export function Sidebar(
  props: { recentTasks?: string[]; onNewChat?: () => void } = {},
) {
  const [collapsed, setCollapsed] = createSignal(false);
  const [sidebarWidth, setSidebarWidth] = createSignal(SIDEBAR_DEFAULT_WIDTH);
  const [isResizing, setIsResizing] = createSignal(false);
  let resizePointerId: number | null = null;
  let resizeHandle: HTMLElement | null = null;
  let sidebarElement: HTMLElement | null = null;
  const recents = () =>
    props.recentTasks?.length ? props.recentTasks : recentItems;

  const updateSidebarWidth = (width: number) => {
    setSidebarWidth(clampSidebarWidth(Math.round(width)));
  };

  const handleResizePointerMove = (event: PointerEvent) => {
    if (!isResizing()) return;

    const sidebarLeft = sidebarElement?.getBoundingClientRect().left ?? 0;
    updateSidebarWidth(event.clientX - sidebarLeft);
  };

  const finishResize = () => {
    resizePointerId = null;
    resizeHandle = null;
    setIsResizing(false);
  };

  const handleResizePointerUp = () => {
    if (!isResizing()) return;

    resizeHandle?.releasePointerCapture?.(resizePointerId ?? 0);
    finishResize();
  };

  onMount(() => {
    window.addEventListener("pointermove", handleResizePointerMove);
    window.addEventListener("pointerup", handleResizePointerUp);
    window.addEventListener("pointercancel", handleResizePointerUp);
  });

  onCleanup(() => {
    window.removeEventListener("pointermove", handleResizePointerMove);
    window.removeEventListener("pointerup", handleResizePointerUp);
    window.removeEventListener("pointercancel", handleResizePointerUp);
  });

  const handleResizePointerDown = (event: PointerEvent) => {
    if (event.button !== undefined && event.button !== 0) return;

    resizePointerId = event.pointerId;
    resizeHandle = event.currentTarget as HTMLElement;
    setIsResizing(true);
    resizeHandle.setPointerCapture?.(event.pointerId);
  };

  const handleResizeKeyDown = (event: KeyboardEvent) => {
    const currentWidth = sidebarWidth();
    const nextWidth =
      event.key === "ArrowLeft"
        ? currentWidth - SIDEBAR_RESIZE_STEP
        : event.key === "ArrowRight"
          ? currentWidth + SIDEBAR_RESIZE_STEP
          : event.key === "Home"
            ? SIDEBAR_MIN_WIDTH
            : event.key === "End"
              ? SIDEBAR_MAX_WIDTH
              : null;

    if (nextWidth === null) return;

    event.preventDefault();
    updateSidebarWidth(nextWidth);
  };

  return (
    <nav
      aria-label="Main navigation"
      class={`sidebar ${collapsed() ? "sidebar--collapsed" : ""}`}
      data-collapsed={collapsed()}
      data-resizing={isResizing()}
      ref={(element) => {
        sidebarElement = element;
      }}
      style={`--sidebar-width: ${sidebarWidth()}px`}
    >
      <header class="sidebar__header">
        <button class="brand" title="Kiss Worker" type="button">
          <span aria-hidden="true" class="brand__mark">
            kw
          </span>
          <Show when={!collapsed()}>
            <span class="brand__name">Kiss Worker</span>
          </Show>
        </button>
        <button
          aria-label={collapsed() ? "Expand sidebar" : "Collapse sidebar"}
          class="icon-button sidebar__toggle"
          title={collapsed() ? "Expand sidebar" : "Collapse sidebar"}
          type="button"
          onClick={() => setCollapsed((value) => !value)}
        >
          <Icon name="collapse" size={20} />
        </button>
      </header>

      <div class="sidebar__content">
        <button
          aria-label="New chat"
          class="new-chat"
          type="button"
          onClick={props.onNewChat}
        >
          <Icon name="plus" size={19} />
          <Show when={!collapsed()}>
            <span>New chat</span>
          </Show>
        </button>

        <SidebarSection collapsed={collapsed()} label="Navigate">
          <For each={appNavigation}>
            {(item) => <SidebarLink {...item} collapsed={collapsed()} />}
          </For>
        </SidebarSection>

        <SidebarSection collapsed={collapsed()} label="Pinned">
          <For each={pinnedItems}>
            {(item) => (
              <button
                aria-label={item}
                class="sidebar-link sidebar-link--subtle"
                title={collapsed() ? item : undefined}
                type="button"
              >
                <Icon name="pin" size={18} />
                <Show when={!collapsed()}>
                  <span class="sidebar-link__label">{item}</span>
                </Show>
              </button>
            )}
          </For>
        </SidebarSection>

        <SidebarSection collapsed={collapsed()} label="Projects">
          <For each={projectItems}>
            {(item) => <SidebarLink {...item} collapsed={collapsed()} />}
          </For>
        </SidebarSection>

        <SidebarSection collapsed={collapsed()} label="Recents">
          <For each={recents()}>
            {(item) => (
              <button
                aria-label={item}
                class="sidebar-link sidebar-link--subtle"
                title={collapsed() ? item : undefined}
                type="button"
              >
                <Icon name="clock" size={18} />
                <Show when={!collapsed()}>
                  <span class="sidebar-link__label">{item}</span>
                </Show>
              </button>
            )}
          </For>
        </SidebarSection>
      </div>

      <Show when={!collapsed()}>
        <div
          aria-label="Resize sidebar"
          aria-orientation="vertical"
          aria-valuemax={SIDEBAR_MAX_WIDTH}
          aria-valuemin={SIDEBAR_MIN_WIDTH}
          aria-valuenow={sidebarWidth()}
          class="sidebar__resizer"
          role="separator"
          tabindex="0"
          onKeyDown={handleResizeKeyDown}
          onPointerCancel={handleResizePointerUp}
          onPointerDown={handleResizePointerDown}
          onPointerMove={handleResizePointerMove}
          onPointerUp={handleResizePointerUp}
        />
      </Show>
    </nav>
  );
}
