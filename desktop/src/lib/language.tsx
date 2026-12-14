import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { toast } from "sonner";
import en from "../locales/en.json";
import zhCN from "../locales/zh-CN.json";
import ja from "../locales/ja.json";

export const languages = {
  en: "English",
  "zh-CN": "简体中文",
  ja: "日本語",
} as const;
export type Locale = keyof typeof languages;
export type Messages = typeof en;
export type MessageKey = keyof Messages;
const dictionaries: Record<Locale, Messages> = { en, "zh-CN": zhCN, ja };
const storageKey = "pixen.locale";

function isLocale(value: unknown): value is Locale {
  return typeof value === "string" && Object.hasOwn(languages, value);
}
function initialLocale(): Locale {
  try {
    const saved = localStorage.getItem(storageKey);
    if (isLocale(saved)) return saved;
  } catch {
    /* Private browsing can disable storage. */
  }
  return "en";
}

const LanguageContext = createContext<{
  locale: Locale;
  changeLanguage: (value: string) => void;
} | null>(null);
export function LanguageProvider({ children }: { children: ReactNode }) {
  const [locale, setLocale] = useState(initialLocale);
  useEffect(() => {
    document.documentElement.lang = locale;
    document.title = "Pixen · " + dictionaries[locale].workspace;
    if (isTauri()) {
      void invoke("set_language", { locale }).catch(() =>
        toast.error(dictionaries[locale].trayLanguageError),
      );
    }
  }, [locale]);

  function changeLanguage(value: string) {
    if (!isLocale(value) || value === locale) return;
    toast.dismiss();
    setLocale(value);
    try {
      localStorage.setItem(storageKey, value);
    } catch {
      toast.error(dictionaries[value].languageSaveError);
    }
  }
  return (
    <LanguageContext.Provider value={{ locale, changeLanguage }}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage() {
  const ctx = useContext(LanguageContext);
  if (!ctx) throw new Error("Missing LanguageProvider");
  const t = dictionaries[ctx.locale];
  const kinds: Record<string, string> = {
    terminal: t.terminal,
    code: t.code,
    ui: t.ui,
    document: t.document,
    text: t.text,
    error: t.error,
    unknown: t.unknown,
  };
  return {
    ...ctx,
    t,
    kind: (value: string) => kinds[value] ?? t.unknown,
    regionCount: (count: number) =>
      (count === 1 ? t.regionOne : t.regionMany).replace(
        "{count}",
        String(count),
      ),
    async copy(value: string) {
      try {
        await navigator.clipboard.writeText(value);
        toast.success(t.copied);
      } catch {
        toast.error(t.copyError);
      }
    },
  };
}
