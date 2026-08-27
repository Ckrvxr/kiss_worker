import {
  For,
  Show,
  createSignal,
  onCleanup,
  onMount,
  type JSX,
} from "solid-js";
import { Icon, type IconName } from "../../components/Icon";
import type { TaskRecord } from "../home/task-state";

type SidebarItem = {
  label: string;
  icon: IconName;
};

type ProjectItem = SidebarItem & {
  folderPath: string;
  conversations: TaskRecord[];
};

const appNavigation: SidebarItem[] = [
  { label: "Scheduled", icon: "calendar" },
  { label: "Plugins", icon: "puzzle" },
  { label: "Settings", icon: "settings" },
];

const SIDEBAR_PAGE_SIZE = 4;

const SIDEBAR_DEFAULT_WIDTH = 260;
const SIDEBAR_MIN_WIDTH = 220;
const SIDEBAR_MAX_WIDTH = 420;
const SIDEBAR_RESIZE_STEP = 16;

function clampSidebarWidth(width: number): number {
  return Math.min(SIDEBAR_MAX_WIDTH, Math.max(SIDEBAR_MIN_WIDTH, width));
}

function projectLabel(folderPath: string): string {
  const name = folderPath.split(/[\\/]/).filter(Boolean).at(-1) ?? folderPath;
  return name
    .replace(/[-_]+/g, " ")
    .replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
}

function groupProjects(tasks: TaskRecord[]): ProjectItem[] {
  const groups = new Map<string, ProjectItem>();

  for (const task of tasks) {
    const project = groups.get(task.folderPath);
    if (project) {
      project.conversations.push(task);
      continue;
    }

    groups.set(task.folderPath, {
      label: projectLabel(task.folderPath),
      icon: "code",
      folderPath: task.folderPath,
      conversations: [task],
    });
  }

  return [...groups.values()];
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
  expanded: boolean;
  children: JSX.Element;
  onToggle: () => void;
}) {
  return (
    <section
      aria-label={props.label}
      class={`sidebar-section ${props.expanded ? "" : "sidebar-section--collapsed"}`}
    >
      <Show when={!props.collapsed}>
        <div class="sidebar-section__header">
          <h2 class="sidebar-section__title">{props.label}</h2>
          <button
            aria-expanded={props.expanded}
            aria-label={`${props.expanded ? "Collapse" : "Expand"} ${props.label}`}
            class="sidebar-section__toggle"
            title={`${props.expanded ? "Collapse" : "Expand"} ${props.label}`}
            type="button"
            onClick={props.onToggle}
          >
            <Icon
              name={props.expanded ? "chevron-down" : "chevron-right"}
              size={15}
            />
          </button>
        </div>
      </Show>
      <Show when={props.expanded}>{props.children}</Show>
    </section>
  );
}

function ProjectGroup(props: {
  project: ProjectItem;
  collapsed: boolean;
  expanded: boolean;
  conversations: TaskRecord[];
  visibleCount: number;
  onToggle: () => void;
  onLoadMore: () => void;
  onConversationSelect?: (task: TaskRecord) => void;
}) {
  return (
    <Show
      when={!props.collapsed}
      fallback={<SidebarLink {...props.project} collapsed={props.collapsed} />}
    >
      <div class="sidebar-project">
        <button
          aria-expanded={props.expanded}
          aria-label={props.project.label}
          class="sidebar-link sidebar-project__toggle"
          type="button"
          onClick={props.onToggle}
        >
          <Icon name={props.project.icon} size={19} />
          <span class="sidebar-link__label">{props.project.label}</span>
          <Icon
            class="sidebar-project__chevron"
            name={props.expanded ? "chevron-down" : "chevron-right"}
            size={16}
          />
        </button>

        <Show when={props.expanded}>
          <div class="sidebar-project__sessions">
            <For each={props.conversations.slice(0, props.visibleCount)}>
              {(conversation) => (
                <button
                  aria-label={conversation.title}
                  class="sidebar-link sidebar-link--subtle sidebar-link--nested"
                  title={conversation.title}
                  type="button"
                  onClick={() => props.onConversationSelect?.(conversation)}
                >
                  <Icon name="message" size={17} />
                  <span class="sidebar-link__label">{conversation.title}</span>
                </button>
              )}
            </For>
            <Show when={props.conversations.length > props.visibleCount}>
              <button
                aria-label={`Load more conversations in ${props.project.label}`}
                class="sidebar-load-more"
                type="button"
                onClick={props.onLoadMore}
              >
                Load more
              </button>
            </Show>
          </div>
        </Show>
      </div>
    </Show>
  );
}

export type SidebarProps = {
  tasks?: TaskRecord[];
  onNewChat?: () => void;
  onConversationSelect?: (task: TaskRecord) => void;
};

export function Sidebar(props: SidebarProps = {}) {
  const [collapsed, setCollapsed] = createSignal(false);
  const [sidebarWidth, setSidebarWidth] = createSignal(SIDEBAR_DEFAULT_WIDTH);
  const [isResizing, setIsResizing] = createSignal(false);
  const [isSearchOpen, setIsSearchOpen] = createSignal(false);
  const [searchQuery, setSearchQuery] = createSignal("");
  const [recentVisibleCount, setRecentVisibleCount] =
    createSignal(SIDEBAR_PAGE_SIZE);
  const [projectVisibleCounts, setProjectVisibleCounts] = createSignal<
    Record<string, number>
  >({});
  const [expandedProjects, setExpandedProjects] = createSignal<
    Record<string, boolean>
  >({});
  const [expandedSections, setExpandedSections] = createSignal<
    Record<string, boolean>
  >({});
  let resizePointerId: number | null = null;
  let resizeHandle: HTMLElement | null = null;
  let sidebarElement: HTMLElement | null = null;
  const tasks = () => props.tasks ?? [];
  const projectItems = () => groupProjects(tasks());
  const recents = () => tasks();

  const normalizedSearchQuery = () => searchQuery().trim().toLowerCase();
  const matchesSearch = (label: string) => {
    const query = normalizedSearchQuery();
    return !query || label.toLowerCase().includes(query);
  };
  const filteredProjectItems = () =>
    projectItems().filter(
      (item) =>
        matchesSearch(item.label) ||
        item.conversations.some((task) => matchesSearch(task.title)),
    );
  const filteredRecentItems = () =>
    recents().filter((task) => matchesSearch(task.title));
  const filteredProjectConversations = (item: ProjectItem) => {
    const query = normalizedSearchQuery();
    if (!query || item.label.toLowerCase().includes(query)) {
      return item.conversations;
    }

    return item.conversations.filter((task) => matchesSearch(task.title));
  };
  const visibleRecentItems = () =>
    filteredRecentItems().slice(0, recentVisibleCount());
  const visibleProjectCount = (folderPath: string) =>
    projectVisibleCounts()[folderPath] ?? SIDEBAR_PAGE_SIZE;
  const isProjectExpanded = (label: string) =>
    expandedProjects()[label] ?? true;
  const isSectionExpanded = (label: string) =>
    expandedSections()[label] ?? true;
  const hasSearchResults = () =>
    filteredProjectItems().length > 0 || filteredRecentItems().length > 0;

  const closeSearch = () => {
    setIsSearchOpen(false);
    setSearchQuery("");
  };

  const handleSearchKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") closeSearch();
  };

  const toggleProject = (label: string) => {
    setExpandedProjects((projects) => ({
      ...projects,
      [label]: !isProjectExpanded(label),
    }));
  };

  const toggleSection = (label: string) => {
    setExpandedSections((sections) => ({
      ...sections,
      [label]: !isSectionExpanded(label),
    }));
  };

  const loadMoreProjectConversations = (folderPath: string) => {
    setProjectVisibleCounts((counts) => ({
      ...counts,
      [folderPath]: visibleProjectCount(folderPath) + SIDEBAR_PAGE_SIZE,
    }));
  };

  const loadMoreRecentItems = () => {
    setRecentVisibleCount((count) => count + SIDEBAR_PAGE_SIZE);
  };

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
        <div class="sidebar__fixed-controls">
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

          <Show when={!collapsed()}>
            <Show
              when={isSearchOpen()}
              fallback={
                <button
                  aria-label="Search"
                  class="sidebar-search"
                  title="Search"
                  type="button"
                  onClick={() => setIsSearchOpen(true)}
                >
                  <Icon name="search" size={19} />
                  <span>Search</span>
                </button>
              }
            >
              <div class="sidebar-search sidebar-search--input">
                <Icon name="search" size={19} />
                <input
                  ref={(element) => {
                    queueMicrotask(() => {
                      if (element.isConnected) element.focus();
                    });
                  }}
                  aria-label="Search"
                  class="sidebar-search__input"
                  placeholder="Search"
                  type="search"
                  value={searchQuery()}
                  onInput={(event) => setSearchQuery(event.currentTarget.value)}
                  onKeyDown={handleSearchKeyDown}
                />
                <button
                  aria-label="Close conversation search"
                  class="sidebar-search__close"
                  title="Close search"
                  type="button"
                  onClick={closeSearch}
                >
                  <Icon name="close" size={15} />
                </button>
              </div>
            </Show>
          </Show>
        </div>

        <div class="sidebar__scroll-content">
          <SidebarSection
            collapsed={collapsed()}
            expanded={isSectionExpanded("Navigate")}
            label="Navigate"
            onToggle={() => toggleSection("Navigate")}
          >
            <For each={appNavigation}>
              {(item) => <SidebarLink {...item} collapsed={collapsed()} />}
            </For>
          </SidebarSection>

          <Show when={filteredProjectItems().length > 0}>
            <SidebarSection
              collapsed={collapsed()}
              expanded={isSectionExpanded("Projects")}
              label="Projects"
              onToggle={() => toggleSection("Projects")}
            >
              <For each={filteredProjectItems()}>
                {(item) => (
                  <ProjectGroup
                    collapsed={collapsed()}
                    conversations={filteredProjectConversations(item)}
                    expanded={isProjectExpanded(item.label)}
                    project={item}
                    visibleCount={visibleProjectCount(item.folderPath)}
                    onLoadMore={() =>
                      loadMoreProjectConversations(item.folderPath)
                    }
                    onConversationSelect={props.onConversationSelect}
                    onToggle={() => toggleProject(item.label)}
                  />
                )}
              </For>
            </SidebarSection>
          </Show>

          <Show when={visibleRecentItems().length > 0}>
            <SidebarSection
              collapsed={collapsed()}
              expanded={isSectionExpanded("Recents")}
              label="Recents"
              onToggle={() => toggleSection("Recents")}
            >
              <For each={visibleRecentItems()}>
                {(item) => (
                  <button
                    aria-label={item.title}
                    class="sidebar-link sidebar-link--subtle"
                    title={collapsed() ? item.title : undefined}
                    type="button"
                    onClick={() => props.onConversationSelect?.(item)}
                  >
                    <Icon name="clock" size={18} />
                    <Show when={!collapsed()}>
                      <span class="sidebar-link__label">{item.title}</span>
                    </Show>
                  </button>
                )}
              </For>
              <Show when={filteredRecentItems().length > recentVisibleCount()}>
                <button
                  aria-label="Load more recent conversations"
                  class="sidebar-load-more sidebar-load-more--recent"
                  type="button"
                  onClick={loadMoreRecentItems}
                >
                  Load more
                </button>
              </Show>
            </SidebarSection>
          </Show>

          <Show
            when={
              isSearchOpen() && normalizedSearchQuery() && !hasSearchResults()
            }
          >
            <p class="sidebar-search__empty" role="status">
              No matching conversations
            </p>
          </Show>
        </div>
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
