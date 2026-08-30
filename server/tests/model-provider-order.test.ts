import { describe, expect, it } from "vitest";

import {
  normalizeProviderOrder,
  orderModelsByProviderOrder,
  orderProviders,
  validateProviderOrder,
} from "../src/pi/model-provider-order.js";

describe("model provider order", () => {
  it("keeps persisted providers first and appends newly added providers", () => {
    expect(
      normalizeProviderOrder(
        ["openrouter", "ollama", "anthropic"],
        ["ollama", "missing", "openrouter"],
      ),
    ).toEqual(["ollama", "openrouter", "anthropic"]);
  });

  it("rejects incomplete, duplicate, and unknown provider orders", () => {
    expect(() =>
      validateProviderOrder(["ollama", "openrouter"], ["openrouter"]),
    ).toThrow("供应商排序必须包含全部已添加供应商且不能重复。");
    expect(() =>
      validateProviderOrder(["ollama", "ollama"], ["openrouter", "ollama"]),
    ).toThrow("供应商排序必须包含全部已添加供应商且不能重复。");
    expect(() =>
      validateProviderOrder(["missing", "ollama"], ["openrouter", "ollama"]),
    ).toThrow("供应商排序必须包含全部已添加供应商且不能重复。");
  });

  it("orders providers and groups models without changing intra-provider order", () => {
    const providers = [{ id: "openrouter" }, { id: "ollama" }];
    const models = [
      { providerId: "openrouter", id: "a" },
      { providerId: "ollama", id: "b" },
      { providerId: "openrouter", id: "c" },
    ];

    expect(orderProviders(providers, ["ollama", "openrouter"])).toEqual([
      { id: "ollama" },
      { id: "openrouter" },
    ]);
    expect(
      orderModelsByProviderOrder(models, ["ollama", "openrouter"]),
    ).toEqual([
      { providerId: "ollama", id: "b" },
      { providerId: "openrouter", id: "a" },
      { providerId: "openrouter", id: "c" },
    ]);
  });
});
