import { describe, expect, it } from "vitest";
import { parseAgentError } from "../src/ui/features/conversation/error-formatter";

describe("parseAgentError", () => {
  const fakeT = (key: string) => key;

  it("parses model_cooldown OpenAI API error", () => {
    const raw =
      'OpenAI API error (429): {"code":"model_cooldown","message":"All credentials for model gpt-5.6-luna are cooling down via provider codex"}';
    const result = parseAgentError(raw, fakeT);

    expect(result.category).toBe("cooldown");
    expect(result.title).toBe("conversation.errorCategory.cooldown");
    expect(result.detail).toBe(
      "All credentials for model gpt-5.6-luna are cooling down via provider codex",
    );
    expect(result.tip).toBe("conversation.errorTips.cooldown");
  });

  it("parses insufficient_quota OpenAI API error", () => {
    const raw =
      'OpenAI API error (429): {"error":{"message":"You exceeded your current quota","type":"insufficient_quota"}}';
    const result = parseAgentError(raw, fakeT);

    expect(result.category).toBe("quota");
    expect(result.title).toBe("conversation.errorCategory.quota");
    expect(result.detail).toBe("You exceeded your current quota");
    expect(result.tip).toBe("conversation.errorTips.quota");
  });

  it("parses 401 invalid API key error", () => {
    const raw =
      'OpenAI API error (401): {"error":{"message":"Incorrect API key provided","code":"invalid_api_key"}}';
    const result = parseAgentError(raw, fakeT);

    expect(result.category).toBe("auth");
    expect(result.title).toBe("conversation.errorCategory.auth");
    expect(result.tip).toBe("conversation.errorTips.auth");
  });

  it("parses connection refused network error", () => {
    const raw = "TypeError: fetch failed (ECONNREFUSED 127.0.0.1:8317)";
    const result = parseAgentError(raw, fakeT);

    expect(result.category).toBe("network");
    expect(result.title).toBe("conversation.errorCategory.network");
    expect(result.tip).toBe("conversation.errorTips.network");
  });

  it("handles missing or empty errors gracefully", () => {
    const result = parseAgentError("", fakeT);

    expect(result.category).toBe("general");
    expect(result.title).toBe("conversation.errorTitle");
    expect(result.tip).toBe("conversation.errorTips.general");
  });
});
