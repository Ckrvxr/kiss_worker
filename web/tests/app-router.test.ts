import { afterEach, describe, expect, it } from "vitest";
import {
  conversationRoute,
  createAppRouter,
  parseAppRoute,
  settingsRoute,
} from "../src/ui/app/app-router";

describe("app router", () => {
  afterEach(() => {
    window.history.replaceState({}, "", "/");
  });

  it("parses the home, conversation, settings, and development routes", () => {
    expect(parseAppRoute("/")).toEqual({ name: "home" });
    expect(parseAppRoute("/conversation/session%201")).toEqual({
      name: "conversation",
      sessionId: "session 1",
    });
    expect(parseAppRoute("/settings")).toEqual({
      name: "settings",
      entryId: "general",
    });
    expect(parseAppRoute("/settings/reverse-proxy")).toEqual({
      name: "settings",
      entryId: "reverse-proxy",
    });
    expect(parseAppRoute("/scheduled")).toEqual({
      name: "development",
      page: "scheduled",
    });
    expect(parseAppRoute("/capabilities/")).toEqual({
      name: "development",
      page: "capabilities",
    });
    expect(parseAppRoute("/statistics/")).toEqual({
      name: "development",
      page: "statistics",
    });
    expect(parseAppRoute("/unknown")).toEqual({ name: "home" });
  });

  it("updates the browser URL and route state when navigating", () => {
    const router = createAppRouter();

    router.navigate({ name: "conversation", sessionId: "session 1" });

    expect(window.location.pathname).toBe(conversationRoute("session 1"));
    expect(router.route()).toEqual({
      name: "conversation",
      sessionId: "session 1",
    });

    router.navigate({ name: "settings", entryId: "appearance" });

    expect(window.location.pathname).toBe(settingsRoute("appearance"));
    expect(router.route()).toEqual({
      name: "settings",
      entryId: "appearance",
    });

    window.history.replaceState({}, "", "/");
    window.dispatchEvent(new PopStateEvent("popstate"));
    expect(router.route()).toEqual({ name: "home" });

    router.dispose();
  });
});
