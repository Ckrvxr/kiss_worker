import { describe, expect, it } from "vitest";
import {
  LOCALE_STORAGE_KEY,
  createI18nStore,
  type StorageLike,
} from "../src/i18n/i18n";

function createMemoryStorage(): StorageLike {
  const values = new Map<string, string>();
  return {
    getItem: (key) => values.get(key) ?? null,
    removeItem: (key) => values.delete(key),
    setItem: (key, value) => values.set(key, value),
  };
}

describe("i18n store", () => {
  it("uses the system locale when no user preference is saved", () => {
    const store = createI18nStore({
      storage: createMemoryStorage(),
      systemLocale: "en-GB",
    });

    expect(store.preference()).toBe("system");
    expect(store.locale()).toBe("en-US");
    expect(store.t("home.greeting")).toBe("Good afternoon, ready to begin?");
  });

  it("switches immediately and persists an explicit locale", () => {
    const storage = createMemoryStorage();
    const store = createI18nStore({ storage, systemLocale: "en-US" });

    store.setPreference("zh-CN");

    expect(store.locale()).toBe("zh-CN");
    expect(store.preference()).toBe("zh-CN");
    expect(storage.getItem(LOCALE_STORAGE_KEY)).toBe("zh-CN");
    expect(store.t("home.greeting")).toBe("下午好，准备开始吗？");
  });

  it("falls back to English for an unsupported system locale", () => {
    const store = createI18nStore({
      storage: createMemoryStorage(),
      systemLocale: "ja-JP",
    });

    expect(store.locale()).toBe("en-US");
    expect(store.t("missing.key", undefined, "Fallback copy")).toBe(
      "Fallback copy",
    );
  });

  it("restores an explicit locale from storage", () => {
    const storage = createMemoryStorage();
    storage.setItem(LOCALE_STORAGE_KEY, "zh-CN");

    const store = createI18nStore({ storage, systemLocale: "en-US" });

    expect(store.preference()).toBe("zh-CN");
    expect(store.locale()).toBe("zh-CN");
  });
});
