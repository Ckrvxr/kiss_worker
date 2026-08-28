import { afterEach, describe, expect, it } from "vitest";
import {
  conversationRoute,
  createAppRouter,
  parseAppRoute,
} from "../src/ui/app/app-router";

describe("app router", () => {
  afterEach(() => {
    window.history.replaceState({}, "", "/");
  });

  it("parses the home and conversation routes", () => {
    expect(parseAppRoute("/")).toEqual({ name: "home" });
    expect(parseAppRoute("/conversation/session%201")).toEqual({
      name: "conversation",
      sessionId: "session 1",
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

    window.history.replaceState({}, "", "/");
    window.dispatchEvent(new PopStateEvent("popstate"));
    expect(router.route()).toEqual({ name: "home" });

    router.dispose();
  });
});
