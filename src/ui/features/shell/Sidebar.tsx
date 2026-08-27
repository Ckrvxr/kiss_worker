import { For, Show, createSignal, type JSX } from "solid-js";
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
        <span>{props.label}</span>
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
  const recents = () =>
    props.recentTasks?.length ? props.recentTasks : recentItems;

  return (
    <nav
      aria-label="Main navigation"
      class={`sidebar ${collapsed() ? "sidebar--collapsed" : ""}`}
      data-collapsed={collapsed()}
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
                  <span>{item}</span>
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
                  <span>{item}</span>
                </Show>
              </button>
            )}
          </For>
        </SidebarSection>
      </div>

      <footer class="sidebar__footer">
        <div aria-hidden="true" class="avatar">
          KW
        </div>
        <Show when={!collapsed()}>
          <div class="profile-copy">
            <strong>Local workspace</strong>
            <span>Ready to explore</span>
          </div>
          <Icon name="chevron-right" size={17} />
        </Show>
      </footer>
    </nav>
  );
}
