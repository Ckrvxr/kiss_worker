import { createSignal, type Accessor } from "solid-js";

export type AppRoute =
  | { name: "home" }
  | { name: "conversation"; sessionId: string }
  | { name: "settings"; entryId: string }
  | { name: "capabilities" }
  | { name: "development"; page: "scheduled" | "statistics" };

type NavigationMode = "push" | "replace";

export function conversationRoute(sessionId: string): string {
  return `/conversation/${encodeURIComponent(sessionId)}`;
}

export function settingsRoute(entryId: string): string {
  return `/settings/${encodeURIComponent(entryId)}`;
}

export function routePath(route: AppRoute): string {
  if (route.name === "home") return "/";
  if (route.name === "conversation") return conversationRoute(route.sessionId);
  if (route.name === "capabilities") return "/capabilities";
  if (route.name === "development") return `/${route.page}`;
  return settingsRoute(route.entryId);
}

export function parseAppRoute(pathname: string): AppRoute {
  const prefix = "/conversation/";
  if (pathname === "/settings" || pathname === "/settings/") {
    return { name: "settings", entryId: "general" };
  }

  const settingsPrefix = "/settings/";
  if (pathname.startsWith(settingsPrefix)) {
    const entryId = decodeRouteSegment(pathname.slice(settingsPrefix.length));
    return entryId
      ? { name: "settings", entryId }
      : { name: "settings", entryId: "general" };
  }

  if (pathname === "/scheduled" || pathname === "/scheduled/") {
    return { name: "development", page: "scheduled" };
  }
  if (pathname === "/capabilities" || pathname === "/capabilities/") {
    return { name: "capabilities" };
  }
  if (pathname === "/statistics" || pathname === "/statistics/") {
    return { name: "development", page: "statistics" };
  }

  if (!pathname.startsWith(prefix)) return { name: "home" };

  const sessionId = decodeRouteSegment(pathname.slice(prefix.length));
  return sessionId ? { name: "conversation", sessionId } : { name: "home" };
}

function decodeRouteSegment(segment: string): string | null {
  if (!segment || segment.includes("/")) return null;

  try {
    const decoded = decodeURIComponent(segment);
    return decoded.trim() ? decoded : null;
  } catch {
    return null;
  }
}

export type AppRouter = {
  route: Accessor<AppRoute>;
  navigate: (route: AppRoute, mode?: NavigationMode) => void;
  dispose: () => void;
};

export function createAppRouter(targetWindow: Window = window): AppRouter {
  const [route, setRoute] = createSignal<AppRoute>(
    parseAppRoute(targetWindow.location.pathname),
  );

  const handlePopState = () => {
    setRoute(parseAppRoute(targetWindow.location.pathname));
  };

  targetWindow.addEventListener("popstate", handlePopState);

  const navigate = (nextRoute: AppRoute, mode: NavigationMode = "push") => {
    const nextPath = routePath(nextRoute);
    if (targetWindow.location.pathname !== nextPath) {
      const updateHistory =
        mode === "replace"
          ? targetWindow.history.replaceState.bind(targetWindow.history)
          : targetWindow.history.pushState.bind(targetWindow.history);
      updateHistory({}, "", nextPath);
    }
    setRoute(nextRoute);
  };

  return {
    route,
    navigate,
    dispose: () => targetWindow.removeEventListener("popstate", handlePopState),
  };
}
