import {
  For,
  Show,
  createEffect,
  createSignal,
  onCleanup,
  onMount,
} from "solid-js";
import { useI18n } from "../../i18n/i18n";

const CONTEXT_MENU_MARGIN = 8;

export type ContextMenuItem = {
  id: string;
  label: string;
  tone?: "default" | "danger";
  onSelect: () => void;
};

export type ContextMenuProps = {
  position: { x: number; y: number };
  mode: "menu" | "confirm";
  items?: ContextMenuItem[];
  title?: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  pending?: boolean;
  onConfirm?: () => void | Promise<void>;
  onDismiss: () => void;
};

export function ContextMenu(props: ContextMenuProps) {
  const { t } = useI18n();
  let menuElement: HTMLDivElement | undefined;
  const [menuPosition, setMenuPosition] = createSignal(props.position);

  const updatePosition = () => {
    if (!menuElement) return;

    const bounds = menuElement.getBoundingClientRect();
    const maximumX = Math.max(
      CONTEXT_MENU_MARGIN,
      window.innerWidth - bounds.width - CONTEXT_MENU_MARGIN,
    );
    const maximumY = Math.max(
      CONTEXT_MENU_MARGIN,
      window.innerHeight - bounds.height - CONTEXT_MENU_MARGIN,
    );
    const nextPosition = {
      x: Math.min(maximumX, Math.max(CONTEXT_MENU_MARGIN, props.position.x)),
      y: Math.min(maximumY, Math.max(CONTEXT_MENU_MARGIN, props.position.y)),
    };
    const currentPosition = menuPosition();
    if (
      currentPosition.x !== nextPosition.x ||
      currentPosition.y !== nextPosition.y
    ) {
      setMenuPosition(nextPosition);
    }
  };

  const handlePointerDown = (event: PointerEvent) => {
    const target = event.target;
    if (!(target instanceof Node) || !menuElement?.contains(target)) {
      props.onDismiss();
    }
  };

  const handleKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    props.onDismiss();
  };

  createEffect(() => {
    props.position.x;
    props.position.y;
    props.mode;
    props.pending;
    queueMicrotask(updatePosition);
  });

  onMount(() => {
    menuElement?.focus();
    document.addEventListener("pointerdown", handlePointerDown, true);
    document.addEventListener("keydown", handleKeyDown);
    window.addEventListener("resize", updatePosition);
    updatePosition();
  });

  onCleanup(() => {
    document.removeEventListener("pointerdown", handlePointerDown, true);
    document.removeEventListener("keydown", handleKeyDown);
    window.removeEventListener("resize", updatePosition);
  });

  return (
    <div
      ref={(element) => {
        menuElement = element;
      }}
      aria-label={
        props.mode === "confirm"
          ? t("sidebar.confirmDeleteSession")
          : t("sidebar.sessionMenu")
      }
      class="context-menu"
      role={props.mode === "confirm" ? "alertdialog" : "menu"}
      style={{
        left: `${menuPosition().x}px`,
        top: `${menuPosition().y}px`,
      }}
      tabindex="-1"
    >
      <Show
        when={props.mode === "confirm"}
        fallback={
          <div class="context-menu__items" role="none">
            <For each={props.items ?? []}>
              {(item) => (
                <button
                  class={`context-menu__item ${
                    item.tone === "danger" ? "context-menu__item--danger" : ""
                  }`}
                  data-menu-item-id={item.id}
                  role="menuitem"
                  type="button"
                  onClick={item.onSelect}
                >
                  {item.label}
                </button>
              )}
            </For>
          </div>
        }
      >
        <div class="context-menu__confirm">
          <p class="context-menu__title">
            {props.title ?? t("sidebar.confirmAction")}
          </p>
          <p class="context-menu__description">
            {props.description ?? t("sidebar.irreversible")}
          </p>
          <div class="context-menu__actions">
            <button
              class="context-menu__button"
              disabled={props.pending}
              type="button"
              onClick={props.onDismiss}
            >
              {props.cancelLabel ?? t("common.cancel")}
            </button>
            <button
              class="context-menu__button context-menu__button--danger"
              disabled={props.pending}
              type="button"
              onClick={() => void props.onConfirm?.()}
            >
              {props.pending
                ? t("sidebar.deleting")
                : (props.confirmLabel ?? t("common.delete"))}
            </button>
          </div>
        </div>
      </Show>
    </div>
  );
}
