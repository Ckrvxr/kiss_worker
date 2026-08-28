import { createSignal, type Accessor } from "solid-js";

export type AppRoute =
  { name: "home" } | { name: "conversation"; sessionId: string };

type NavigationMode = "push" | "replace";

export function conversationRoute(sessionId: string): string {
  return `/conversation/${encodeURIComponent(sessionId)}`;
}

export function routePath(route: AppRoute): string {
  return route.name === "home" ? "/" : conversationRoute(route.sessionId);
}

export function parseAppRoute(pathname: string): AppRoute {
  const prefix = "/conversation/";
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
