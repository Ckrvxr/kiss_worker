import type { JSX } from "solid-js";

export type IconName =
  | "arrow-up"
  | "briefcase"
  | "calendar"
  | "chevron-down"
  | "chevron-right"
  | "clock"
  | "code"
  | "collapse"
  | "folder"
  | "graduation"
  | "message"
  | "pin"
  | "plus"
  | "puzzle"
  | "spark"
  | "settings"
  | "study";

const paths: Record<IconName, JSX.Element> = {
  "arrow-up": <path d="m6 11 6-6 6 6M12 5v14" />,
  briefcase: (
    <path d="M8 7V5.8A1.8 1.8 0 0 1 9.8 4h4.4A1.8 1.8 0 0 1 16 5.8V7m-12 3h16m-12 0v2m8-2v2M5.8 20h12.4A1.8 1.8 0 0 0 20 18.2V8.8A1.8 1.8 0 0 0 18.2 7H5.8A1.8 1.8 0 0 0 4 8.8v9.4A1.8 1.8 0 0 0 5.8 20Z" />
  ),
  calendar: (
    <path d="M6 4v3m12-3v3M4 9h16M6.2 5h11.6A2.2 2.2 0 0 1 20 7.2v10.6a2.2 2.2 0 0 1-2.2 2.2H6.2A2.2 2.2 0 0 1 4 17.8V7.2A2.2 2.2 0 0 1 6.2 5Z" />
  ),
  "chevron-down": <path d="m6 9 6 6 6-6" />,
  "chevron-right": <path d="m9 6 6 6-6 6" />,
  clock: <path d="M12 7v5l3.5 2M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0Z" />,
  code: <path d="m8 8-4 4 4 4m8-8 4 4-4 4m-3-11-2 14" />,
  collapse: <path d="m14 7-5 5 5 5M9 12h10M4 5v14" />,
  folder: (
    <path d="M3.8 7.5h6l1.6 1.8h8.8v8.9a1.8 1.8 0 0 1-1.8 1.8H5.6a1.8 1.8 0 0 1-1.8-1.8V7.5Zm0 0V5.8A1.8 1.8 0 0 1 5.6 4h4l1.8 2.2h5.2" />
  ),
  graduation: (
    <path d="m3 9 9-5 9 5-9 5-9-5Zm4 2.5v4c2.8 2 5.2 2.7 10 0v-4M21 9v6" />
  ),
  message: (
    <path d="M5.4 5h13.2A2.4 2.4 0 0 1 21 7.4v7.2a2.4 2.4 0 0 1-2.4 2.4H11l-4.5 3v-3H5.4A2.4 2.4 0 0 1 3 14.6V7.4A2.4 2.4 0 0 1 5.4 5Z" />
  ),
  pin: (
    <path d="m14.5 4.5 5 5-2.5 1.5-.5 4.2-2 2-2-3-3.5-3.5-3-2 2-2 4.2-.5 1.5-2.5 1.8 1.8ZM12 16l-3 5" />
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  puzzle: (
    <path d="M8.5 5.5A2.5 2.5 0 1 1 13 7h3.5v3a2.5 2.5 0 1 1 0 4v4H12a2.5 2.5 0 1 1-4-2.3H5v-4h2.5a2.5 2.5 0 1 1 1-4.2V5.5Z" />
  ),
  settings: (
    <path d="M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Zm0-4v2m0 11v2m8-7.5h-2m-12 0H4m13.7-5.7-1.4 1.4M7.7 16.3l-1.4 1.4m0-11.4 1.4 1.4m8.6 8.6 1.4 1.4" />
  ),
  spark: (
    <path d="m12 3 1.6 5.4L19 10l-5.4 1.6L12 17l-1.6-5.4L5 10l5.4-1.6L12 3Zm6.5 12 .7 2.3 2.3.7-2.3.7-.7 2.3-.7-2.3-2.3-.7 2.3-.7.7-2.3Z" />
  ),
  study: (
    <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H19v15H6.5A2.5 2.5 0 0 0 4 20.5v-15ZM4 5.5v15M7.5 7H15" />
  ),
};

export function Icon(props: {
  name: IconName;
  size?: number;
  class?: string;
}): JSX.Element {
  return (
    <svg
      aria-hidden="true"
      class={props.class}
      fill="none"
      height={props.size ?? 20}
      stroke="currentColor"
      stroke-linecap="round"
      stroke-linejoin="round"
      stroke-width="1.8"
      viewBox="0 0 24 24"
      width={props.size ?? 20}
    >
      {paths[props.name]}
    </svg>
  );
}
