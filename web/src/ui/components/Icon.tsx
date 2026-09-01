import type { JSX } from "solid-js";
import arrowUp from "@tabler/icons/outline/arrow-up.svg?raw";
import arrowsMaximize from "@tabler/icons/outline/arrows-maximize.svg?raw";
import at from "@tabler/icons/outline/at.svg?raw";
import book from "@tabler/icons/outline/book.svg?raw";
import briefcase from "@tabler/icons/outline/briefcase.svg?raw";
import brandGoogleAnalytics from "@tabler/icons/outline/brand-google-analytics.svg?raw";
import brandWalmart from "@tabler/icons/outline/brand-walmart.svg?raw";
import calendar from "@tabler/icons/outline/calendar.svg?raw";
import chevronDown from "@tabler/icons/outline/chevron-down.svg?raw";
import chevronRight from "@tabler/icons/outline/chevron-right.svg?raw";
import chevronUp from "@tabler/icons/outline/chevron-up.svg?raw";
import clock from "@tabler/icons/outline/clock.svg?raw";
import code from "@tabler/icons/outline/code.svg?raw";
import eye from "@tabler/icons/outline/eye.svg?raw";
import eyeOff from "@tabler/icons/outline/eye-off.svg?raw";
import filePencil from "@tabler/icons/outline/file-pencil.svg?raw";
import filePlus from "@tabler/icons/outline/file-plus.svg?raw";
import fileSearch from "@tabler/icons/outline/file-search.svg?raw";
import folder from "@tabler/icons/outline/folder.svg?raw";
import folderOpen from "@tabler/icons/outline/folder-open.svg?raw";
import folderSearch from "@tabler/icons/outline/folder-search.svg?raw";
import gripVertical from "@tabler/icons/outline/grip-vertical.svg?raw";
import layoutSidebarLeftCollapse from "@tabler/icons/outline/layout-sidebar-left-collapse.svg?raw";
import message from "@tabler/icons/outline/message.svg?raw";
import pin from "@tabler/icons/outline/pin.svg?raw";
import plus from "@tabler/icons/outline/plus.svg?raw";
import puzzle from "@tabler/icons/outline/puzzle.svg?raw";
import refresh from "@tabler/icons/outline/refresh.svg?raw";
import school from "@tabler/icons/outline/school.svg?raw";
import search from "@tabler/icons/outline/search.svg?raw";
import settings from "@tabler/icons/outline/settings.svg?raw";
import sparkleHighlight from "@tabler/icons/outline/sparkle-highlight.svg?raw";
import sparkles from "@tabler/icons/outline/sparkles.svg?raw";
import square from "@tabler/icons/outline/square.svg?raw";
import terminal from "@tabler/icons/outline/terminal-2.svg?raw";
import tool from "@tabler/icons/outline/tool.svg?raw";
import x from "@tabler/icons/outline/x.svg?raw";

export type IconName =
  | "arrow-up"
  | "expand"
  | "at"
  | "briefcase"
  | "brand-google-analytics"
  | "brand-walmart"
  | "calendar"
  | "chevron-down"
  | "chevron-right"
  | "chevron-up"
  | "close"
  | "clock"
  | "code"
  | "collapse"
  | "eye"
  | "eye-off"
  | "file-pencil"
  | "file-plus"
  | "file-search"
  | "folder"
  | "folder-open"
  | "folder-search"
  | "grip-vertical"
  | "graduation"
  | "message"
  | "pin"
  | "plus"
  | "puzzle"
  | "refresh"
  | "search"
  | "spark"
  | "sparkle-highlight"
  | "settings"
  | "square"
  | "study"
  | "terminal"
  | "tool";

const icons: Record<IconName, string> = {
  "arrow-up": arrowUp,
  expand: arrowsMaximize,
  at,
  briefcase,
  "brand-walmart": brandWalmart,
  "brand-google-analytics": brandGoogleAnalytics,
  calendar,
  "chevron-down": chevronDown,
  "chevron-right": chevronRight,
  "chevron-up": chevronUp,
  close: x,
  clock,
  code,
  collapse: layoutSidebarLeftCollapse,
  eye,
  "eye-off": eyeOff,
  "file-pencil": filePencil,
  "file-plus": filePlus,
  "file-search": fileSearch,
  folder,
  "folder-open": folderOpen,
  "folder-search": folderSearch,
  "grip-vertical": gripVertical,
  graduation: school,
  message,
  pin,
  plus,
  puzzle,
  refresh,
  search,
  spark: sparkles,
  "sparkle-highlight": sparkleHighlight,
  settings,
  square,
  study: book,
  terminal,
  tool,
};

function iconContents(markup: string): string {
  return markup.replace(/^\s*<svg[^>]*>/, "").replace(/<\/svg>\s*$/, "");
}

export function Icon(props: {
  name: IconName;
  size?: number;
  class?: string;
}): JSX.Element {
  return (
    <svg
      aria-hidden="true"
      class={`tabler-icon ${props.class ?? ""}`}
      data-icon={props.name}
      fill="none"
      height={props.size ?? 20}
      innerHTML={iconContents(icons[props.name])}
      stroke="currentColor"
      stroke-linecap="round"
      stroke-linejoin="round"
      stroke-width="1.8"
      viewBox="0 0 24 24"
      width={props.size ?? 20}
    />
  );
}
