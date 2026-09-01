import {
  For,
  Show,
  createEffect,
  createSignal,
  onCleanup,
  onMount,
  type JSX,
} from "solid-js";
import { ContextMenu } from "../../components/ContextMenu";
import { Icon, type IconName } from "../../components/Icon";
import type { SessionRecord } from "../home/task-state";
import { useI18n } from "../../../i18n/i18n";
import type { AgentSettings } from "../../../client/agent-contract";

type SidebarItem = {
  id: "scheduled" | "capabilities" | "statistics" | "settings";
  icon: IconName;
};

const appNavigation: SidebarItem[] = [
  { id: "scheduled", icon: "calendar" },
  { id: "capabilities", icon: "sparkle-highlight" },
  { id: "statistics", icon: "brand-google-analytics" },
  { id: "settings", icon: "settings" },
];

const SIDEBAR_PAGE_SIZE = 4;

const SIDEBAR_DEFAULT_WIDTH = 260;
const SIDEBAR_MIN_WIDTH = 220;
const SIDEBAR_MAX_WIDTH = 420;
const SIDEBAR_RESIZE_STEP = 16;

type ContextMenuState = {
  session: SessionRecord;
  position: { x: number; y: number };
  mode: "menu" | "confirm";
  pending: boolean;
};

type SessionIndicatorState =
  "running" | "completed" | "error" | "interrupted" | "unknown";

function sessionIndicatorState(
  session: SessionRecord,
): SessionIndicatorState | undefined {
  if (
    session.executionState === "running" ||
    session.executionState === "aborting"
  ) {
    return "running";
  }
  if (
    session.attentionState === "completed" ||
    session.attentionState === "error" ||
    session.attentionState === "interrupted" ||
    session.attentionState === "unknown"
  ) {
    return session.attentionState;
  }
  return undefined;
}

function SessionIndicator(props: { state?: SessionIndicatorState }) {
  const { t } = useI18n();
  const symbol = () => {
    switch (props.state) {
      case "running":
        return "◉";
      case "completed":
        return "✓";
      case "error":
        return "!";
      case "interrupted":
        return "—";
      case "unknown":
        return "?";
      default:
        return "";
    }
  };

  return (
    <Show when={props.state}>
      {(state) => (
        <span
          aria-label={t(`sidebar.sessionState.${state()}`)}
          class={`sidebar-session-indicator sidebar-session-indicator--${state()}`}
          title={t(`sidebar.sessionState.${state()}`)}
        >
          {symbol()}
        </span>
      )}
    </Show>
  );
}

function clampSidebarWidth(width: number): number {
  return Math.min(SIDEBAR_MAX_WIDTH, Math.max(SIDEBAR_MIN_WIDTH, width));
}

function SidebarLink(
  props: SidebarItem & {
    label: string;
    collapsed: boolean;
    active?: boolean;
    onClick?: () => void;
  },
) {
  return (
    <button
      aria-label={props.label}
      aria-current={props.active ? "page" : undefined}
      class={`sidebar-link ${props.active ? "sidebar-link--active" : ""}`}
      title={props.collapsed ? props.label : undefined}
      type="button"
      onClick={props.onClick}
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
  topbar?: boolean;
  expanded: boolean;
  children: JSX.Element;
  onToggle: () => void;
}) {
  const { t } = useI18n();
  const toggleLabel = () =>
    props.expanded
      ? t("sidebar.sectionCollapse", { label: props.label })
      : t("sidebar.sectionExpand", { label: props.label });

  return (
    <section
      aria-label={props.label}
      class={`sidebar-section ${props.expanded ? "" : "sidebar-section--collapsed"} ${props.topbar ? "sidebar-section--topbar" : ""}`}
    >
      <Show when={!props.collapsed && !props.topbar}>
        <div class="sidebar-section__header">
          <h2 class="sidebar-section__title">{props.label}</h2>
          <button
            aria-expanded={props.expanded}
            aria-label={toggleLabel()}
            class="sidebar-section__toggle"
            title={toggleLabel()}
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
      <Show when={props.expanded || props.topbar}>{props.children}</Show>
    </section>
  );
}

export type SidebarProps = {
  sessions?: SessionRecord[];
  settings?: AgentSettings;
  activeSessionId?: string;
  activePage?: SidebarItem["id"];
  onNewChat?: () => void;
  onScheduled?: () => void;
  onCapabilities?: () => void;
  onStatistics?: () => void;
  onSettings?: () => void;
  onSessionSelect?: (session: SessionRecord) => void;
  onSessionDelete?: (session: SessionRecord) => void | Promise<void>;
};

export function Sidebar(props: SidebarProps = {}) {
  const { t } = useI18n();
  const [collapsed, setCollapsed] = createSignal(false);
  const [responsiveMode, setResponsiveMode] = createSignal<
    "expanded" | "collapsed" | "topbar"
  >("expanded");
  const [sidebarWidth, setSidebarWidth] = createSignal(SIDEBAR_DEFAULT_WIDTH);
  const [isResizing, setIsResizing] = createSignal(false);
  const [isSearchOpen, setIsSearchOpen] = createSignal(false);
  const [searchQuery, setSearchQuery] = createSignal("");
  const [sessionVisibleCount, setSessionVisibleCount] =
    createSignal(SIDEBAR_PAGE_SIZE);
  const [expandedSections, setExpandedSections] = createSignal<
    Record<string, boolean>
  >({});
  const [contextMenu, setContextMenu] = createSignal<ContextMenuState | null>(
    null,
  );
  let resizePointerId: number | null = null;
  let resizeHandle: HTMLElement | null = null;
  let sidebarElement: HTMLElement | null = null;
  let disposeResponsiveListeners: (() => void) | undefined;
  let appliedConfiguredWidth: number | undefined;
  const sessions = () => props.sessions ?? [];

  const isResponsiveCollapsed = () => responsiveMode() !== "expanded";
  const isTopbar = () => responsiveMode() === "topbar";
  const isCollapsed = () => collapsed() || isResponsiveCollapsed();

  const normalizedSearchQuery = () => searchQuery().trim().toLowerCase();
  const matchesSearch = (label: string) => {
    const query = normalizedSearchQuery();
    return !query || label.toLowerCase().includes(query);
  };
  const filteredSessions = () =>
    sessions().filter((session) => matchesSearch(session.title));
  const visibleSessions = () =>
    filteredSessions().slice(0, sessionVisibleCount());
  const isSectionExpanded = (sectionId: string) =>
    expandedSections()[sectionId] ?? true;
  const hasSearchResults = () => filteredSessions().length > 0;
  const sidebarSearchEnabled = () =>
    props.settings?.["sidebar-search"] !== false;

  const configuredSidebarWidth = () => {
    switch (props.settings?.["sidebar-width"]) {
      case "compact":
        return 236;
      case "wide":
        return 340;
      default:
        return SIDEBAR_DEFAULT_WIDTH;
    }
  };

  createEffect(() => {
    const configuredWidth = configuredSidebarWidth();
    if (!isResizing() && configuredWidth !== appliedConfiguredWidth) {
      appliedConfiguredWidth = configuredWidth;
      setSidebarWidth(configuredWidth);
    }
  });
  createEffect(() => {
    if (!sidebarSearchEnabled()) {
      setIsSearchOpen(false);
      setSearchQuery("");
    }
  });

  const closeSearch = () => {
    setIsSearchOpen(false);
    setSearchQuery("");
  };

  const handleSearchKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") closeSearch();
  };

  const toggleSection = (sectionId: string) => {
    setExpandedSections((sections) => ({
      ...sections,
      [sectionId]: !isSectionExpanded(sectionId),
    }));
  };

  const loadMoreSessions = () => {
    setSessionVisibleCount((count) => count + SIDEBAR_PAGE_SIZE);
  };

  const openSessionContextMenu = (
    event: MouseEvent,
    session: SessionRecord,
  ) => {
    event.preventDefault();
    setContextMenu({
      session,
      position: { x: event.clientX, y: event.clientY },
      mode: "menu",
      pending: false,
    });
  };

  const requestSessionDelete = () => {
    setContextMenu((current) =>
      current ? { ...current, mode: "confirm" } : current,
    );
  };

  const dismissContextMenu = () => {
    if (contextMenu()?.pending) return;
    setContextMenu(null);
  };

  const confirmSessionDelete = async () => {
    const current = contextMenu();
    if (!current || current.pending) return;

    if (!props.onSessionDelete) {
      setContextMenu(null);
      return;
    }

    setContextMenu({ ...current, pending: true });
    try {
      await props.onSessionDelete(current.session);
      setContextMenu(null);
    } catch {
      setContextMenu((latest) =>
        latest ? { ...latest, pending: false } : latest,
      );
    }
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

    if (typeof window.matchMedia !== "function") return;

    const collapsedMediaQuery = window.matchMedia("(max-width: 599px)");
    const topbarMediaQuery = window.matchMedia("(max-width: 499px)");
    const updateResponsiveMode = () => {
      const nextMode = topbarMediaQuery.matches
        ? "topbar"
        : collapsedMediaQuery.matches
          ? "collapsed"
          : "expanded";
      setResponsiveMode(nextMode);
      if (nextMode !== "expanded") setCollapsed(true);
    };
    const subscribe = (query: MediaQueryList) => {
      if (query.addEventListener) {
        query.addEventListener("change", updateResponsiveMode);
      } else {
        query.addListener?.(updateResponsiveMode);
      }
    };
    const unsubscribe = (query: MediaQueryList) => {
      if (query.removeEventListener) {
        query.removeEventListener("change", updateResponsiveMode);
      } else {
        query.removeListener?.(updateResponsiveMode);
      }
    };

    subscribe(collapsedMediaQuery);
    subscribe(topbarMediaQuery);
    window.addEventListener("resize", updateResponsiveMode);
    updateResponsiveMode();
    disposeResponsiveListeners = () => {
      unsubscribe(collapsedMediaQuery);
      unsubscribe(topbarMediaQuery);
      window.removeEventListener("resize", updateResponsiveMode);
    };
  });

  onCleanup(() => {
    window.removeEventListener("pointermove", handleResizePointerMove);
    window.removeEventListener("pointerup", handleResizePointerUp);
    window.removeEventListener("pointercancel", handleResizePointerUp);
    disposeResponsiveListeners?.();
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
      aria-label={t("sidebar.mainNavigation")}
      class={`sidebar ${isCollapsed() ? "sidebar--collapsed" : ""} ${isTopbar() ? "sidebar--topbar" : ""}`}
      data-collapsed={isCollapsed()}
      data-layout-mode={
        responsiveMode() === "expanded" && isCollapsed()
          ? "collapsed"
          : responsiveMode()
      }
      data-resizing={isResizing()}
      ref={(element) => {
        sidebarElement = element;
      }}
      style={`--sidebar-width: ${sidebarWidth()}px`}
    >
      <header class="sidebar__header">
        <button class="brand" title={t("sidebar.brand")} type="button">
          <span aria-hidden="true" class="brand__mark">
            kw
          </span>
          <Show when={!isCollapsed()}>
            <span class="brand__name">Kiss Worker</span>
          </Show>
        </button>
        <Show when={!isResponsiveCollapsed()}>
          <button
            aria-label={
              collapsed() ? t("sidebar.expand") : t("sidebar.collapse")
            }
            class="icon-button sidebar__toggle"
            title={collapsed() ? t("sidebar.expand") : t("sidebar.collapse")}
            type="button"
            onClick={() => setCollapsed((value) => !value)}
          >
            <Icon name="collapse" size={20} />
          </button>
        </Show>
      </header>

      <div class="sidebar__content">
        <div class="sidebar__fixed-controls">
          <button
            aria-label={t("sidebar.newChat")}
            class="new-chat"
            title={isCollapsed() ? t("sidebar.newChat") : undefined}
            type="button"
            onClick={props.onNewChat}
          >
            <Icon name="plus" size={19} />
            <Show when={!isCollapsed()}>
              <span>{t("sidebar.newChat")}</span>
            </Show>
          </button>

          <Show when={sidebarSearchEnabled() && (!isCollapsed() || isTopbar())}>
            <Show
              when={isSearchOpen()}
              fallback={
                <button
                  aria-label={t("sidebar.search")}
                  class={`sidebar-search ${isTopbar() ? "sidebar-search--topbar" : ""}`}
                  title={t("sidebar.search")}
                  type="button"
                  onClick={() => setIsSearchOpen(true)}
                >
                  <Icon name="search" size={19} />
                  <Show when={!isTopbar()}>
                    <span>{t("sidebar.search")}</span>
                  </Show>
                </button>
              }
            >
              <div
                class={`sidebar-search sidebar-search--input ${isTopbar() ? "sidebar-search--topbar-input" : ""}`}
              >
                <Icon name="search" size={19} />
                <input
                  ref={(element) => {
                    queueMicrotask(() => {
                      if (element.isConnected) element.focus();
                    });
                  }}
                  aria-label={t("sidebar.search")}
                  class="sidebar-search__input"
                  placeholder={t("sidebar.search")}
                  type="search"
                  value={searchQuery()}
                  onInput={(event) => setSearchQuery(event.currentTarget.value)}
                  onKeyDown={handleSearchKeyDown}
                />
                <button
                  aria-label={t("sidebar.closeSearch")}
                  class="sidebar-search__close"
                  title={t("sidebar.closeSearch")}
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
            collapsed={isCollapsed()}
            expanded={isSectionExpanded("navigation")}
            label={t("sidebar.navigation")}
            topbar={isTopbar()}
            onToggle={() => toggleSection("navigation")}
          >
            <For each={appNavigation}>
              {(item) => (
                <SidebarLink
                  {...item}
                  label={t(`sidebar.${item.id}`)}
                  active={item.id === props.activePage}
                  collapsed={isCollapsed()}
                  onClick={
                    item.id === "scheduled"
                      ? props.onScheduled
                      : item.id === "capabilities"
                        ? props.onCapabilities
                        : item.id === "statistics"
                          ? props.onStatistics
                          : props.onSettings
                  }
                />
              )}
            </For>
          </SidebarSection>

          <Show when={visibleSessions().length > 0}>
            <SidebarSection
              collapsed={isCollapsed()}
              expanded={isSectionExpanded("conversations")}
              label={t("sidebar.conversations")}
              topbar={isTopbar()}
              onToggle={() => toggleSection("conversations")}
            >
              <For each={visibleSessions()}>
                {(item) => (
                  <button
                    aria-label={item.title}
                    aria-current={
                      props.activeSessionId === item.id ? "page" : undefined
                    }
                    class={`sidebar-link sidebar-link--subtle ${
                      props.activeSessionId === item.id
                        ? "sidebar-link--active"
                        : ""
                    }`}
                    data-session-id={item.id}
                    title={isCollapsed() ? item.title : undefined}
                    type="button"
                    onClick={() => props.onSessionSelect?.(item)}
                    onContextMenu={(event) =>
                      openSessionContextMenu(event, item)
                    }
                  >
                    <Icon name="message" size={18} />
                    <Show when={!isCollapsed()}>
                      <span class="sidebar-link__label">{item.title}</span>
                    </Show>
                    <SessionIndicator state={sessionIndicatorState(item)} />
                  </button>
                )}
              </For>
              <Show
                when={
                  !isCollapsed() &&
                  filteredSessions().length > sessionVisibleCount()
                }
              >
                <button
                  aria-label={t("sidebar.loadMore")}
                  class="sidebar-load-more"
                  type="button"
                  onClick={loadMoreSessions}
                >
                  <Show when={isTopbar()} fallback={t("sidebar.loadMore")}>
                    <Icon name="chevron-right" size={17} />
                  </Show>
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
              {t("sidebar.noMatchingConversations")}
            </p>
          </Show>
        </div>
      </div>

      <Show when={!isCollapsed() && !isTopbar()}>
        <div
          aria-label={t("sidebar.resize")}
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

      <Show when={contextMenu()}>
        <ContextMenu
          confirmLabel={t("sidebar.deleteSession")}
          description={t("sidebar.deleteDescription")}
          items={[
            {
              id: "delete-session",
              label: t("sidebar.deleteSession"),
              tone: "danger",
              onSelect: requestSessionDelete,
            },
          ]}
          mode={contextMenu()?.mode ?? "menu"}
          pending={contextMenu()?.pending ?? false}
          position={contextMenu()?.position ?? { x: 8, y: 8 }}
          title={t("sidebar.confirmDeleteSession")}
          onConfirm={confirmSessionDelete}
          onDismiss={dismissContextMenu}
        />
      </Show>
    </nav>
  );
}
