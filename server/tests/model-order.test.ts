import { describe, expect, it } from "vitest";

import {
  normalizeModelOrder,
  orderModelsByModelOrder,
  orderModelsByName,
  validateModelOrder,
} from "../src/pi/model-order.js";

const models = [
  { id: "gpt-10", name: "GPT 10" },
  { id: "gpt-2", name: "GPT 2" },
  { id: "alpha", name: "Alpha" },
];

describe("model order", () => {
  it("sorts model names naturally and uses IDs as a stable tie breaker", () => {
    expect(orderModelsByName(models).map((model) => model.id)).toEqual([
      "alpha",
      "gpt-2",
      "gpt-10",
    ]);
  });

  it("preserves the manual order and appends models missing from persisted state", () => {
    expect(
      normalizeModelOrder(models, {
        mode: "manual",
        manual: ["gpt-2", "missing", "gpt-2"],
        automatic: ["missing"],
      }),
    ).toEqual({
      mode: "manual",
      manual: ["gpt-2", "gpt-10", "alpha"],
      automatic: ["alpha", "gpt-2", "gpt-10"],
    });
  });

  it("orders models by the selected list and rejects incomplete lists", () => {
    const order = normalizeModelOrder(models, {
      mode: "automatic",
      manual: [],
      automatic: [],
    });

    expect(orderModelsByModelOrder(models, order)).toEqual([
      models[2],
      models[1],
      models[0],
    ]);
    expect(() =>
      validateModelOrder(
        ["gpt-2"],
        order.automatic,
        models.map(({ id }) => id),
      ),
    ).toThrow("模型排序必须包含全部模型且不能重复。");
  });
});
