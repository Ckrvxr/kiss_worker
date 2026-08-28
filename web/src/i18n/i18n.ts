import {
  createContext,
  createComponent,
  createEffect,
  createSignal,
  useContext,
  type Accessor,
  type ParentProps,
} from "solid-js";
import enUS from "./locales/en-US.json";
import zhCN from "./locales/zh-CN.json";

export type Locale = "zh-CN" | "en-US";
export type LocalePreference = "system" | Locale;
export type TranslationParams = Record<string, string | number>;
export type StorageLike = Pick<Storage, "getItem" | "removeItem" | "setItem">;
export type Translate = (
  key: string,
  params?: TranslationParams,
  fallback?: string,
) => string;

export const LOCALE_STORAGE_KEY = "kiss-worker.locale";

const dictionaries: Record<Locale, Record<string, string>> = {
  "en-US": enUS,
  "zh-CN": zhCN,
};

export type I18nStore = {
  locale: Accessor<Locale>;
  preference: Accessor<LocalePreference>;
  setPreference: (preference: LocalePreference) => void;
  t: Translate;
};

export type I18nStoreOptions = {
  storage?: StorageLike;
  systemLocale?: string;
  document?: Pick<Document, "documentElement">;
};

function isLocale(value: string | null | undefined): value is Locale {
  return value === "zh-CN" || value === "en-US";
}

export function resolveLocale(systemLocale: string): Locale {
  return systemLocale.toLowerCase().startsWith("zh") ? "zh-CN" : "en-US";
}

function browserStorage(): StorageLike | undefined {
  if (typeof window === "undefined") return undefined;
  const descriptor = Object.getOwnPropertyDescriptor(window, "localStorage");
  if (!descriptor?.get && !descriptor?.value) return undefined;
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

function browserSystemLocale(): string {
  return typeof navigator === "undefined" ? "en-US" : navigator.language;
}

function interpolate(value: string, params?: TranslationParams): string {
  if (!params) return value;
  return value.replace(/\{\{(\w+)\}\}/g, (placeholder, name) =>
    params[name] === undefined ? placeholder : String(params[name]),
  );
}

export function createI18nStore(options: I18nStoreOptions = {}): I18nStore {
  const storage = options.storage ?? browserStorage();
  const savedPreference = storage?.getItem(LOCALE_STORAGE_KEY);
  const initialPreference: LocalePreference =
    savedPreference === "system" || isLocale(savedPreference)
      ? savedPreference
      : "system";
  const systemLocale = options.systemLocale ?? browserSystemLocale();
  const [preference, setPreferenceSignal] =
    createSignal<LocalePreference>(initialPreference);
  const locale = () =>
    preference() === "system"
      ? resolveLocale(systemLocale)
      : (preference() as Locale);

  const setPreference = (nextPreference: LocalePreference) => {
    setPreferenceSignal(nextPreference);
    if (!storage) return;
    if (nextPreference === "system") {
      storage.removeItem(LOCALE_STORAGE_KEY);
    } else {
      storage.setItem(LOCALE_STORAGE_KEY, nextPreference);
    }
  };

  const t = (
    key: string,
    params?: TranslationParams,
    fallback?: string,
  ): string => {
    const value =
      dictionaries[locale()][key] ??
      dictionaries["en-US"][key] ??
      fallback ??
      key;
    return interpolate(value, params);
  };

  const document = options.document;
  if (document) {
    createEffect(() => {
      document.documentElement.lang = locale();
    });
  }

  return { locale, preference, setPreference, t };
}

const defaultI18nStore = createI18nStore({
  document: typeof document === "undefined" ? undefined : document,
});
const I18nContext = createContext<I18nStore>(defaultI18nStore);

export function I18nProvider(
  props: ParentProps<{ initialPreference?: LocalePreference }>,
) {
  const store = createI18nStore({
    document: typeof document === "undefined" ? undefined : document,
  });
  if (props.initialPreference) store.setPreference(props.initialPreference);

  return createComponent(I18nContext.Provider, {
    value: store,
    get children() {
      return props.children;
    },
  });
}

export function useI18n(): I18nStore {
  return useContext(I18nContext);
}
