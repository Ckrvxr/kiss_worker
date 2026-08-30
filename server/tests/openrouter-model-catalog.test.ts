import { describe, expect, it } from "vitest";

import {
  CUSTOM_PROVIDER_CONTEXT_WINDOW,
  findOpenRouterModel,
  parseOpenRouterModelCatalog,
  resolveOpenRouterMetadata,
  stripOpenRouterProviderPrefix,
} from "../src/pi/openrouter-model-catalog.js";

describe("OpenRouter model catalog metadata", () => {
  it("parses model details and matches a provider model by its bare slug", () => {
    const models = parseOpenRouterModelCatalog({
      data: [
        {
          id: "openai/gpt-5.6-luna",
          canonical_slug: "openai/gpt-5.6-luna-20260709",
          name: "OpenAI: GPT-5.6 Luna",
          context_length: 1_050_000,
          top_provider: { max_completion_tokens: 128_000 },
          architecture: {
            input_modalities: ["text", "image", "file"],
          },
          reasoning: {
            default_enabled: true,
            default_effort: "medium",
            supported_efforts: ["max", "medium", "none"],
          },
        },
      ],
    });

    expect(findOpenRouterModel("gpt-5.6-luna", models)?.id).toBe(
      "openai/gpt-5.6-luna",
    );
    expect(resolveOpenRouterMetadata("gpt-5.6-luna", models)).toEqual({
      name: "GPT-5.6 Luna",
      contextWindow: CUSTOM_PROVIDER_CONTEXT_WINDOW,
      maxTokens: 128_000,
      input: ["text", "image"],
      reasoning: true,
      thinkingLevels: ["off", "max", "medium"],
      defaultThinking: "medium",
    });
  });

  it("uses a smaller OpenRouter context window but caps larger values", () => {
    const models = parseOpenRouterModelCatalog({
      data: [
        { id: "vendor/smaller", context_length: 128_000 },
        { id: "vendor/larger", context_length: 500_000 },
        { id: "vendor/missing" },
      ],
    });

    expect(resolveOpenRouterMetadata("smaller", models)?.contextWindow).toBe(
      128_000,
    );
    expect(resolveOpenRouterMetadata("larger", models)?.contextWindow).toBe(
      CUSTOM_PROVIDER_CONTEXT_WINDOW,
    );
    expect(resolveOpenRouterMetadata("missing", models)?.contextWindow).toBe(
      CUSTOM_PROVIDER_CONTEXT_WINDOW,
    );
  });

  it("ignores malformed catalog entries and ambiguous bare slugs", () => {
    const models = parseOpenRouterModelCatalog({
      data: [
        null,
        { id: "vendor/duplicate" },
        { id: "other/duplicate" },
        { id: 42 },
      ],
    });

    expect(models).toHaveLength(2);
    expect(findOpenRouterModel("duplicate", models)).toBeUndefined();
  });

  it("keeps names unchanged when OpenRouter did not add a provider prefix", () => {
    expect(stripOpenRouterProviderPrefix("Z.ai: GLM 4.7")).toBe("GLM 4.7");
    expect(stripOpenRouterProviderPrefix("GLM 4.7")).toBe("GLM 4.7");
    expect(stripOpenRouterProviderPrefix("GLM 4.7:")).toBe("GLM 4.7:");
    expect(stripOpenRouterProviderPrefix("model:free")).toBe("model:free");
  });
});
