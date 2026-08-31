import type { JSX } from "solid-js";
import arrowUp from "@tabler/icons/outline/arrow-up.svg?raw";
import arrowsMaximize from "@tabler/icons/outline/arrows-maximize.svg?raw";
import at from "@tabler/icons/outline/at.svg?raw";
import book from "@tabler/icons/outline/book.svg?raw";
import briefcase from "@tabler/icons/outline/briefcase.svg?raw";
import brandWalmart from "@tabler/icons/outline/brand-walmart.svg?raw";
import calendar from "@tabler/icons/outline/calendar.svg?raw";
import chevronDown from "@tabler/icons/outline/chevron-down.svg?raw";
import chevronRight from "@tabler/icons/outline/chevron-right.svg?raw";
import chevronUp from "@tabler/icons/outline/chevron-up.svg?raw";
import clock from "@tabler/icons/outline/clock.svg?raw";
import code from "@tabler/icons/outline/code.svg?raw";
import eye from "@tabler/icons/outline/eye.svg?raw";
import eyeOff from "@tabler/icons/outline/eye-off.svg?raw";
import folder from "@tabler/icons/outline/folder.svg?raw";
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
import sparkles from "@tabler/icons/outline/sparkles.svg?raw";
import square from "@tabler/icons/outline/square.svg?raw";
import x from "@tabler/icons/outline/x.svg?raw";

export type IconName =
  | "arrow-up"
  | "expand"
  | "at"
  | "briefcase"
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
  | "folder"
  | "grip-vertical"
  | "graduation"
  | "message"
  | "pin"
  | "plus"
  | "puzzle"
  | "refresh"
  | "search"
  | "spark"
  | "settings"
  | "square"
  | "study";

const icons: Record<IconName, string> = {
  "arrow-up": arrowUp,
  expand: arrowsMaximize,
  at,
  briefcase,
  "brand-walmart": brandWalmart,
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
  folder,
  "grip-vertical": gripVertical,
  graduation: school,
  message,
  pin,
  plus,
  puzzle,
  refresh,
  search,
  spark: sparkles,
  settings,
  square,
  study: book,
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
